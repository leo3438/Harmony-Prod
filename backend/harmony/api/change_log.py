# -*- coding: utf-8 -*-
"""
Harmony — API journal des changements, rempli à la main.

GET    /api/changes         liste (?cluster_id=, ?vm_name=, ?category=)
POST   /api/changes         ajouter
DELETE /api/changes/<id>    supprimer
"""

import uuid
from datetime import datetime, timezone

from flask import Blueprint, g, jsonify, request

from harmony import db
from harmony.api.errors import report_errors
from harmony.api.fields import read_texts

bp = Blueprint('change_log', __name__, url_prefix='/api/changes')
report_errors(bp)

CATEGORIES = ('config', 'deploy', 'security', 'maintenance', 'network', 'incident', 'backup')
SEVERITIES = ('low', 'medium', 'high', 'critical')


@bp.route('', methods=['GET'])
def list_changes():
    cluster_id, vm_name, category = (request.args.get(k) for k in ('cluster_id', 'vm_name', 'category'))
    return jsonify([
        c for c in db.list_changes()
        # Sans cluster ou sans VM, un changement concerne tout le monde
        if (not cluster_id or c['cluster_id'] in (cluster_id, ''))
        and (not vm_name or c['vm_name'] in (vm_name, ''))
        and (not category or c['category'] == category)])


@bp.route('', methods=['POST'])
def create_change():
    try:
        texts = read_texts(request.get_json(silent=True), db.CHANGE_FIELDS)
        if not texts['title']:
            raise ValueError('Titre requis')
        texts['category'] = texts['category'] or 'config'
        texts['severity'] = texts['severity'] or 'medium'
        if texts['category'] not in CATEGORIES or texts['severity'] not in SEVERITIES:
            raise ValueError('Catégorie ou sévérité inconnue')
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    texts['status'] = texts['status'] or 'done'
    texts['author'] = texts['author'] or getattr(g, 'audit_user', '')
    change = {'id': str(uuid.uuid4()), 'ts': datetime.now(timezone.utc).isoformat(), **texts}
    db.save_change(change)
    return jsonify(change), 201


@bp.route('/<change_id>', methods=['DELETE'])
def delete_change(change_id: str):
    if not db.delete_change(change_id):
        return jsonify({'error': 'Changement introuvable'}), 404
    return jsonify({'ok': True})
