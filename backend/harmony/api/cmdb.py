# -*- coding: utf-8 -*-
"""
Harmony — API CMDB : une fiche par machine.

GET    /api/cmdb         liste (?q= cherche dans le nom, les tags et le propriétaire)
POST   /api/cmdb         créer
GET    /api/cmdb/<id>    lire
PUT    /api/cmdb/<id>    remplacer
DELETE /api/cmdb/<id>    supprimer
"""

import uuid
from datetime import datetime, timezone

from flask import Blueprint, jsonify, request

from harmony import db
from harmony.api.errors import report_errors
from harmony.api.fields import read_texts

bp = Blueprint('cmdb', __name__, url_prefix='/api/cmdb')
report_errors(bp)


def _save(entry_id: str, status: int):
    body = request.get_json(silent=True)
    try:
        texts = read_texts(body, db.CMDB_FIELDS)
        vmid = body.get('vmid') or 0
        if isinstance(vmid, bool) or not isinstance(vmid, int) or not 0 <= vmid < 10 ** 9:
            raise ValueError('VMID invalide')
        if not texts['vm_name']:
            raise ValueError('Nom de la VM requis')
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    entry = {'id': entry_id, 'updated_at': datetime.now(timezone.utc).isoformat(), 'vmid': vmid, **texts}
    db.save_cmdb_entry(entry)
    return jsonify(entry), status


@bp.route('', methods=['GET'])
def list_entries():
    q = request.args.get('q', '').lower()
    return jsonify([e for e in db.list_cmdb_entries()
                    if any(q in e[f].lower() for f in ('vm_name', 'tags', 'owner'))])


@bp.route('/<entry_id>', methods=['GET'])
def get_entry(entry_id: str):
    entry = db.get_cmdb_entry(entry_id)
    return jsonify(entry) if entry else (jsonify({'error': 'Fiche introuvable'}), 404)


@bp.route('', methods=['POST'])
def create_entry():
    return _save(str(uuid.uuid4()), 201)


@bp.route('/<entry_id>', methods=['PUT'])
def update_entry(entry_id: str):
    if not db.get_cmdb_entry(entry_id):
        return jsonify({'error': 'Fiche introuvable'}), 404
    return _save(entry_id, 200)


@bp.route('/<entry_id>', methods=['DELETE'])
def delete_entry(entry_id: str):
    if not db.delete_cmdb_entry(entry_id):
        return jsonify({'error': 'Fiche introuvable'}), 404
    return jsonify({'ok': True})
