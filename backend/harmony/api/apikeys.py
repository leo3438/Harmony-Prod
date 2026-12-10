# -*- coding: utf-8 -*-
"""
Harmony — clés d'API, pour les scripts.

GET    /api/auth/api-keys
POST   /api/auth/api-keys        {name, role, days}   le secret n'est donné qu'ici
DELETE /api/auth/api-keys/<id>

S'utilise comme un jeton : « Authorization: Bearer harmony_… ». Une clé ne peut
gérer ni les comptes ni les clés, et cesse de marcher si son auteur n'est plus admin.
"""

import hashlib
import logging
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from flask import Blueprint, g, jsonify, request

from harmony import db
from harmony.api.errors import report_errors
from harmony.auth.manager import API_KEY_PREFIX
from harmony.auth.roles import ASSIGNABLE_ROLES

logger = logging.getLogger('harmony.api.apikeys')
bp = Blueprint('apikeys', __name__, url_prefix='/api/auth')
report_errors(bp)

MAX_DAYS = 3650


@bp.route('/api-keys', methods=['GET'])
def list_api_keys():
    return jsonify({'api_keys': db.list_api_keys()})


@bp.route('/api-keys', methods=['POST'])
def create_api_key():
    body = request.get_json(silent=True) or {}
    name, role, days = body.get('name'), body.get('role'), body.get('days')
    if not isinstance(name, str) or not name.strip():
        return jsonify({'error': 'Nom requis'}), 400
    if role not in ASSIGNABLE_ROLES:
        return jsonify({'error': f'Rôle invalide, attendu : {", ".join(ASSIGNABLE_ROLES)}'}), 400
    if days is not None and (isinstance(days, bool) or not isinstance(days, int) or not 1 <= days <= MAX_DAYS):
        return jsonify({'error': 'Durée invalide'}), 400
    user = getattr(g, 'user', None)
    if not user:
        return jsonify({'error': "Les clés demandent que l'authentification soit active"}), 400

    secret = API_KEY_PREFIX + secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    key = {
        'id': str(uuid.uuid4()),
        'name': name.strip(),
        'role': role,
        'secret_hash': hashlib.sha256(secret.encode()).hexdigest(),
        'user_id': user['id'],
        'created_at': now.isoformat(),
        'expires_at': (now + timedelta(days=days)).isoformat() if days else None,
    }
    db.save_api_key(key)
    logger.info('[apikeys] %r crée la clé %r (%s)', user['username'], key['name'], role)
    return jsonify({'id': key['id'], 'key_secret': secret}), 201


@bp.route('/api-keys/<key_id>', methods=['DELETE'])
def revoke_api_key(key_id: str):
    db.revoke_api_key(key_id)
    return jsonify({'status': 'revoked'})
