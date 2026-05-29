# -*- coding: utf-8 -*-
"""
ArmonyProx — API gestion utilisateurs / accès Proxmox.

GET    /api/clusters/<id>/access/users
POST   /api/clusters/<id>/access/users
PUT    /api/clusters/<id>/access/users/<userid>
DELETE /api/clusters/<id>/access/users/<userid>
POST   /api/clusters/<id>/access/users/<userid>/password
GET    /api/clusters/<id>/access/roles
GET    /api/clusters/<id>/access/acl
PUT    /api/clusters/<id>/access/acl
GET    /api/clusters/<id>/access/users/<userid>/tokens
POST   /api/clusters/<id>/access/users/<userid>/tokens/<tokenid>
DELETE /api/clusters/<id>/access/users/<userid>/tokens/<tokenid>
GET    /api/clusters/<id>/access/groups
"""

import logging
from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.users')
bp = Blueprint('users', __name__, url_prefix='/api/clusters')


def _client(cluster_id):
    c = mgr.get(cluster_id)
    if not c:
        return None, (jsonify({'error': f'Cluster {cluster_id} non connecté'}), 404)
    return c, None


# ── Utilisateurs ──────────────────────────────────────────────────────────────

@bp.route('/<cluster_id>/access/users', methods=['GET'])
def list_users(cluster_id):
    client, err = _client(cluster_id)
    if err:
        return err
    try:
        users = client.users_list()
        # Enrichir avec les tokens
        for u in users:
            uid = u.get('userid', '')
            try:
                u['tokens'] = client.user_tokens(uid)
            except Exception:
                u['tokens'] = []
        return jsonify({'users': users})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/access/users', methods=['POST'])
def create_user(cluster_id):
    client, err = _client(cluster_id)
    if err:
        return err
    body = request.get_json(force=True) or {}
    userid   = body.get('userid', '').strip()
    password = body.get('password', '').strip()
    comment  = body.get('comment', '')
    enable   = body.get('enable', True)
    groups   = body.get('groups', [])
    if not userid:
        return jsonify({'error': '"userid" requis'}), 400
    try:
        client.user_create(userid, password, comment, enable, groups)
        logger.info(f'[users] {cluster_id}: created {userid}')
        return jsonify({'ok': True, 'userid': userid})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/access/users/<path:userid>', methods=['PUT'])
def update_user(cluster_id, userid):
    client, err = _client(cluster_id)
    if err:
        return err
    body = request.get_json(force=True) or {}
    try:
        client.user_update(userid, **body)
        return jsonify({'ok': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/access/users/<path:userid>', methods=['DELETE'])
def delete_user(cluster_id, userid):
    client, err = _client(cluster_id)
    if err:
        return err
    try:
        client.user_delete(userid)
        logger.info(f'[users] {cluster_id}: deleted {userid}')
        return jsonify({'ok': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/access/users/<path:userid>/password', methods=['POST'])
def change_password(cluster_id, userid):
    client, err = _client(cluster_id)
    if err:
        return err
    body = request.get_json(force=True) or {}
    password = body.get('password', '').strip()
    if not password or len(password) < 5:
        return jsonify({'error': 'Mot de passe trop court (min 5 caractères)'}), 400
    try:
        client.user_change_password(userid, password)
        return jsonify({'ok': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


# ── Rôles & ACL ───────────────────────────────────────────────────────────────

@bp.route('/<cluster_id>/access/roles', methods=['GET'])
def list_roles(cluster_id):
    client, err = _client(cluster_id)
    if err:
        return err
    try:
        return jsonify({'roles': client.roles_list()})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/access/acl', methods=['GET'])
def list_acl(cluster_id):
    client, err = _client(cluster_id)
    if err:
        return err
    try:
        return jsonify({'acl': client.acl_list()})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/access/acl', methods=['PUT'])
def update_acl(cluster_id):
    client, err = _client(cluster_id)
    if err:
        return err
    body = request.get_json(force=True) or {}
    path      = body.get('path', '/')
    role      = body.get('role', '')
    users     = body.get('users', [])
    groups    = body.get('groups', [])
    propagate = body.get('propagate', True)
    delete    = body.get('delete', False)
    if not role:
        return jsonify({'error': '"role" requis'}), 400
    try:
        client.acl_update(path, role, users, groups, propagate, delete)
        return jsonify({'ok': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


# ── Tokens API ────────────────────────────────────────────────────────────────

@bp.route('/<cluster_id>/access/users/<path:userid>/tokens', methods=['GET'])
def list_tokens(cluster_id, userid):
    client, err = _client(cluster_id)
    if err:
        return err
    try:
        return jsonify({'tokens': client.user_tokens(userid)})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/access/users/<path:userid>/tokens/<tokenid>', methods=['POST'])
def create_token(cluster_id, userid, tokenid):
    client, err = _client(cluster_id)
    if err:
        return err
    body    = request.get_json(force=True) or {}
    comment = body.get('comment', '')
    expire  = int(body.get('expire', 0))
    try:
        result = client.user_token_create(userid, tokenid, comment, expire)
        logger.info(f'[users] {cluster_id}: token {userid}!{tokenid} créé')
        return jsonify({'ok': True, 'token': result})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/access/users/<path:userid>/tokens/<tokenid>', methods=['DELETE'])
def delete_token(cluster_id, userid, tokenid):
    client, err = _client(cluster_id)
    if err:
        return err
    try:
        client.user_token_delete(userid, tokenid)
        return jsonify({'ok': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


# ── Groupes ───────────────────────────────────────────────────────────────────

@bp.route('/<cluster_id>/access/groups', methods=['GET'])
def list_groups(cluster_id):
    client, err = _client(cluster_id)
    if err:
        return err
    try:
        return jsonify({'groups': client.groups_list()})
    except Exception as e:
        return jsonify({'error': str(e)}), 500
