# -*- coding: utf-8 -*-
"""
Harmony — Portail client (accès restreint).

POST /api/clients/<id>/credentials     créer/modifier le login du portail client
DELETE /api/clients/<id>/credentials   supprimer le login
GET  /api/clients/<id>/credentials     vérifier si un login existe

GET  /api/portal/me                    infos du client connecté
GET  /api/portal/vms                   VMs du client connecté (lecture seule)
"""

import logging
from flask import Blueprint, jsonify, request
from werkzeug.security import generate_password_hash

from harmony import db
from harmony.auth import manager as auth_mgr
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.api.portal')

# Blueprint pour gérer les credentials depuis la fiche admin
creds_bp = Blueprint('client_credentials', __name__, url_prefix='/api/clients')

# Blueprint pour le portail client lui-même
portal_bp = Blueprint('portal', __name__, url_prefix='/api/portal')


def _get_portal_user():
    """Retourne le user connecté si c'est un client portal, sinon None."""
    auth_header = request.headers.get('Authorization', '')
    if not auth_header.startswith('Bearer '):
        return None
    token = auth_header[7:].strip()
    user = auth_mgr.verify_token(token)
    if user and user.get('role') == 'client' and user.get('client_id'):
        return user
    return None


# ── Gestion des credentials depuis l'admin ────────────────────────────────────

@creds_bp.route('/<client_id>/credentials', methods=['GET'])
def get_credentials(client_id: str):
    if not db.get_client(client_id):
        return jsonify({'error': 'introuvable'}), 404
    cu = db.get_client_user(client_id)
    return jsonify({'has_credentials': bool(cu), 'username': cu['username'] if cu else None})


@creds_bp.route('/<client_id>/credentials', methods=['POST'])
def set_credentials(client_id: str):
    if not db.get_client(client_id):
        return jsonify({'error': 'introuvable'}), 404
    body = request.get_json(silent=True) or {}
    username = (body.get('username') or '').strip()
    password = body.get('password') or ''
    if not username or not password:
        return jsonify({'error': 'username et password requis'}), 400
    if len(password) < 6:
        return jsonify({'error': 'Le mot de passe doit faire au moins 6 caractères'}), 400
    db.upsert_client_credentials(client_id, username, generate_password_hash(password))
    logger.info(f'[portal] Credentials créés pour client {client_id} → {username}')
    return jsonify({'status': 'ok', 'username': username})


@creds_bp.route('/<client_id>/credentials', methods=['DELETE'])
def delete_credentials(client_id: str):
    if not db.get_client(client_id):
        return jsonify({'error': 'introuvable'}), 404
    db.delete_client_credentials(client_id)
    return jsonify({'status': 'ok'})


# ── API portail client ─────────────────────────────────────────────────────────

@portal_bp.route('/me', methods=['GET'])
def portal_me():
    user = _get_portal_user()
    if not user:
        return jsonify({'error': 'Accès portail requis'}), 403
    client = db.get_client(user['client_id'])
    if not client:
        return jsonify({'error': 'Client introuvable'}), 404
    resources = db.get_client_resources(user['client_id'])
    client['resources'] = resources
    client['vm_count'] = len(resources)
    return jsonify({'user': {'username': user['username'], 'role': 'client'}, 'client': client})


@portal_bp.route('/vms', methods=['GET'])
def portal_vms():
    user = _get_portal_user()
    if not user:
        return jsonify({'error': 'Accès portail requis'}), 403
    resources = db.get_client_resources(user['client_id'])
    vms = []
    for r in resources:
        client = mgr.get(r['cluster_id'])
        vm_info = {
            'vmid': r['vmid'],
            'name': r['vm_name'] or f"VM {r['vmid']}",
            'type': r['vmtype'],
            'node': r['node'],
            'cluster_id': r['cluster_id'],
            'status': 'unknown',
            'cpu': 0, 'maxcpu': 1, 'mem': 0, 'maxmem': 1,
            'disk': 0, 'maxdisk': 1, 'uptime': 0,
        }
        if client:
            try:
                resources_list = client.cluster_resources()
                match = next((x for x in resources_list if x.get('vmid') == r['vmid'] and x.get('node') == r['node']), None)
                if match:
                    vm_info.update({
                        'status': match.get('status', 'unknown'),
                        'cpu': match.get('cpu', 0),
                        'maxcpu': match.get('maxcpu', 1),
                        'mem': match.get('mem', 0),
                        'maxmem': match.get('maxmem', 1),
                        'disk': match.get('disk', 0),
                        'maxdisk': match.get('maxdisk', 1),
                        'uptime': match.get('uptime', 0),
                    })
            except Exception:
                pass
        vms.append(vm_info)
    return jsonify({'vms': vms})
