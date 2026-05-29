# -*- coding: utf-8 -*-
"""
ArmonyProx — API Keys & RBAC.

GET    /api/auth/api-keys
POST   /api/auth/api-keys
DELETE /api/auth/api-keys/<id>
GET    /api/auth/rbac/roles
POST   /api/auth/rbac/roles
DELETE /api/auth/rbac/roles/<id>
"""

import logging
import uuid
import secrets
import hashlib
from datetime import datetime, timezone
from flask import Blueprint, jsonify, request
from armony import db

logger = logging.getLogger('armony.api.apikeys')
bp = Blueprint('apikeys', __name__, url_prefix='/api/auth')

VALID_PERMISSIONS = ['read', 'write', 'admin']


@bp.route('/api-keys', methods=['GET'])
def list_api_keys():
    user_id = request.headers.get('X-User-Id', 'default')
    try:
        keys = db.list_api_keys(user_id)
        # Ne jamais exposer le secret en clair dans la liste
        safe_keys = [{k: v for k, v in key.items() if k != 'key_secret_hash'} for key in keys]
        return jsonify({'api_keys': safe_keys})
    except Exception as e:
        logger.warning(f'[apikeys] list_api_keys: {e}')
        return jsonify({'api_keys': []})


@bp.route('/api-keys', methods=['POST'])
def create_api_key():
    body = request.get_json(silent=True) or {}
    name = body.get('name', '').strip()
    permissions = body.get('permissions', ['read'])

    if not name:
        return jsonify({'error': 'name requis'}), 400

    invalid = [p for p in permissions if p not in VALID_PERMISSIONS]
    if invalid:
        return jsonify({'error': f'Permissions invalides: {invalid}'}), 400

    user_id = request.headers.get('X-User-Id', 'default')
    key_secret = f'armony_{secrets.token_urlsafe(32)}'
    key_id = str(uuid.uuid4())
    key_secret_hash = hashlib.sha256(key_secret.encode()).hexdigest()

    import json as _json
    key_record = {
        'id': key_id,
        'user_id': user_id,
        'name': name,
        'permissions': _json.dumps(permissions),
        'key_secret_hash': key_secret_hash,
        'created_at': datetime.now(timezone.utc).isoformat(),
        'last_used': None,
    }

    try:
        db.create_api_key_record(key_record)
        return jsonify({
            'status': 'ok',
            'id': key_id,
            'name': name,
            'permissions': permissions,
            'key_secret': key_secret,  # One-time exposure
            'created_at': key_record['created_at'],
        }), 201
    except Exception as e:
        logger.warning(f'[apikeys] create_api_key: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/api-keys/<key_id>', methods=['DELETE'])
def revoke_api_key(key_id: str):
    try:
        db.revoke_api_key(key_id)
        return jsonify({'status': 'revoked'})
    except Exception as e:
        logger.warning(f'[apikeys] revoke_api_key: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/rbac/roles', methods=['GET'])
def list_rbac_roles():
    try:
        roles = db.list_rbac_roles()
        return jsonify({'roles': roles})
    except Exception as e:
        logger.warning(f'[apikeys] list_rbac_roles: {e}')
        return jsonify({'roles': []})


@bp.route('/rbac/roles', methods=['POST'])
def create_rbac_role():
    body = request.get_json(silent=True) or {}
    name = body.get('name', '').strip()
    if not name:
        return jsonify({'error': 'name requis'}), 400

    import json as _json
    role = {
        'id': str(uuid.uuid4()),
        'name': name,
        'permissions': _json.dumps(body.get('permissions', [])),
        'cluster_ids': _json.dumps(body.get('cluster_ids', [])),
        'created_at': datetime.now(timezone.utc).isoformat(),
    }
    try:
        db.save_rbac_role(role)
        return jsonify({'status': 'ok', **role}), 201
    except Exception as e:
        logger.warning(f'[apikeys] create_rbac_role: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/rbac/roles/<role_id>', methods=['DELETE'])
def delete_rbac_role(role_id: str):
    try:
        db.delete_rbac_role(role_id)
        return jsonify({'status': 'deleted'})
    except Exception as e:
        logger.warning(f'[apikeys] delete_rbac_role: {e}')
        return jsonify({'error': str(e)}), 500
