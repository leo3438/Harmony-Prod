# -*- coding: utf-8 -*-
import uuid, datetime
from flask import Blueprint, request, jsonify
import logging

logger = logging.getLogger('harmony.api.cmdb')
bp = Blueprint('cmdb', __name__, url_prefix='/api/cmdb')

# En mémoire : perdu au redémarrage (voir TODO)
_STORE: dict = {}

@bp.route('', methods=['GET'])
def list_entries():
    q = request.args.get('q', '').lower()
    entries = list(_STORE.values())
    if q:
        entries = [e for e in entries if q in e.get('vm_name','').lower() or q in e.get('tags','').lower() or q in e.get('owner','').lower()]
    return jsonify(entries)


@bp.route('/<entry_id>', methods=['GET'])
def get_entry(entry_id: str):
    e = _STORE.get(entry_id)
    if not e:
        return jsonify({'error': 'not found'}), 404
    return jsonify(e)


@bp.route('', methods=['POST'])
def create_entry():
    data = request.json or {}
    data['id'] = str(uuid.uuid4())[:8]
    data['updated_at'] = datetime.datetime.utcnow().isoformat()
    _STORE[data['id']] = data
    return jsonify(data), 201


@bp.route('/<entry_id>', methods=['PUT'])
def update_entry(entry_id: str):
    data = request.json or {}
    data['id'] = entry_id
    data['updated_at'] = datetime.datetime.utcnow().isoformat()
    _STORE[entry_id] = data
    return jsonify(data)


@bp.route('/<entry_id>', methods=['DELETE'])
def delete_entry(entry_id: str):
    _STORE.pop(entry_id, None)
    return jsonify({'ok': True})
