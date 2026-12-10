# -*- coding: utf-8 -*-
import uuid, datetime
from flask import Blueprint, request, jsonify
import logging

logger = logging.getLogger('harmony.api.change_log')
bp = Blueprint('change_log', __name__, url_prefix='/api/changes')

_STORE: list = []

CATEGORIES = ['config', 'deploy', 'security', 'maintenance', 'network', 'incident', 'backup']
SEVERITIES  = ['low', 'medium', 'high', 'critical']


@bp.route('', methods=['GET'])
def list_changes():
    cluster_id = request.args.get('cluster_id')
    vm_name    = request.args.get('vm_name')
    category   = request.args.get('category')
    entries    = list(_STORE)
    if cluster_id: entries = [e for e in entries if e.get('cluster_id') == cluster_id or e.get('cluster_id') == 'ALL']
    if vm_name:    entries = [e for e in entries if e.get('vm_name') == vm_name or e.get('vm_name') == 'ALL']
    if category:   entries = [e for e in entries if e.get('category') == category]
    return jsonify(sorted(entries, key=lambda e: e['ts'], reverse=True))


@bp.route('', methods=['POST'])
def create_change():
    data = request.json or {}
    if not data.get('title'):
        return jsonify({'error': 'title required'}), 400
    data['id']     = str(uuid.uuid4())[:8]
    data['ts']     = datetime.datetime.utcnow().isoformat()
    data['status'] = data.get('status', 'done')
    _STORE.insert(0, data)
    return jsonify(data), 201


@bp.route('/<change_id>', methods=['PUT'])
def update_change(change_id: str):
    data = request.json or {}
    data['id'] = change_id
    for i, e in enumerate(_STORE):
        if e['id'] == change_id:
            _STORE[i] = data
            return jsonify(data)
    return jsonify(data)


@bp.route('/<change_id>', methods=['DELETE'])
def delete_change(change_id: str):
    global _STORE
    _STORE = [e for e in _STORE if e['id'] != change_id]
    return jsonify({'ok': True})
