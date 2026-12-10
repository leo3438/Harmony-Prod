# -*- coding: utf-8 -*-
from flask import Blueprint, request, jsonify
from harmony import db

bp = Blueprint('ssh_key_inventory', __name__, url_prefix='/api/ssh-keys')


@bp.route('', methods=['GET'])
def list_keys():
    return jsonify(db.list_ssh_keys())


@bp.route('', methods=['POST'])
def create_key():
    data = request.json or {}
    if not data.get('public_key'):
        return jsonify({'error': 'public_key required'}), 400
    # Calcul fingerprint basique
    if not data.get('fingerprint') and data.get('public_key'):
        import hashlib, base64
        parts = data['public_key'].split()
        if len(parts) >= 2:
            raw = base64.b64decode(parts[1] + '==')
            fp = ':'.join(f'{b:02x}' for b in hashlib.md5(raw).digest())
            data['fingerprint'] = fp
    key = db.save_ssh_key(data)
    return jsonify(key), 201


@bp.route('/<key_id>', methods=['PUT'])
def update_key(key_id: str):
    data = request.json or {}
    data['id'] = key_id
    return jsonify(db.save_ssh_key(data))


@bp.route('/<key_id>', methods=['DELETE'])
def delete_key(key_id: str):
    db.delete_ssh_key(key_id)
    return jsonify({'ok': True})
