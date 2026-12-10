# -*- coding: utf-8 -*-
"""
Harmony — API Pools Proxmox.

GET    /api/clusters/<cid>/pools            liste, avec le nombre de VM
GET    /api/clusters/<cid>/pools/<poolid>   VM du pool
POST   /api/clusters/<cid>/pools            créer       {poolid, comment?}
PUT    /api/clusters/<cid>/pools/<poolid>   VM du pool  {vms_add?, vms_del?}
DELETE /api/clusters/<cid>/pools/<poolid>   supprimer
"""

import logging
import re

from flask import Blueprint, jsonify, request

from harmony.api.errors import report_errors
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.api.pools')
bp = Blueprint('pools', __name__, url_prefix='/api/clusters')
report_errors(bp)

POOLID = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]*')


def _vms(client):
    """VM des pools : cette liste marche avec toutes les versions de Proxmox."""
    return [{'vmid': r['vmid'], 'name': r.get('name') or str(r['vmid']), 'type': r['type'], 'pool': r['pool']}
            for r in client.cluster_resources('vm') if r.get('pool')]


@bp.route('/<cluster_id>/pools', methods=['GET'])
def list_pools(cluster_id: str):
    client = mgr.require(cluster_id)
    vms = _vms(client)
    return jsonify([{
        'poolid': p['poolid'],
        'comment': p.get('comment', ''),
        'members': sum(vm['pool'] == p['poolid'] for vm in vms),
    } for p in client.pools_list()])


@bp.route('/<cluster_id>/pools/<poolid>', methods=['GET'])
def get_pool(cluster_id: str, poolid: str):
    client = mgr.require(cluster_id)
    return jsonify({'poolid': poolid, 'vms': [vm for vm in _vms(client) if vm['pool'] == poolid]})


@bp.route('/<cluster_id>/pools', methods=['POST'])
def create_pool(cluster_id: str):
    client = mgr.require(cluster_id)
    body = request.get_json(silent=True) or {}
    poolid = (body.get('poolid') or '').strip()
    if not POOLID.fullmatch(poolid):
        return jsonify({'error': 'Nom de pool invalide (lettres, chiffres, point, tiret)'}), 400
    client.pool_create(poolid, comment=(body.get('comment') or '').strip())
    logger.info(f'[pools] Pool créé: cluster={cluster_id} poolid={poolid}')
    return jsonify({'status': 'ok', 'poolid': poolid}), 201


@bp.route('/<cluster_id>/pools/<poolid>', methods=['DELETE'])
def delete_pool(cluster_id: str, poolid: str):
    mgr.require(cluster_id).pool_delete(poolid)
    logger.info(f'[pools] Pool supprimé: cluster={cluster_id} poolid={poolid}')
    return jsonify({'status': 'deleted'})


@bp.route('/<cluster_id>/pools/<poolid>', methods=['PUT'])
def update_pool(cluster_id: str, poolid: str):
    """L'API Proxmox traite ajout et retrait séparément : deux appels si nécessaire."""
    client = mgr.require(cluster_id)
    body = request.get_json(silent=True) or {}
    add, remove = body.get('vms_add') or [], body.get('vms_del') or []
    if not add and not remove:
        return jsonify({'error': 'vms_add ou vms_del requis'}), 400
    if not all(isinstance(ids, list) and all(type(i) is int for i in ids) for ids in (add, remove)):
        return jsonify({'error': 'Les VMID doivent être des nombres'}), 400
    if add:
        client.pool_update(poolid, vms_add=add)
    if remove:
        client.pool_update(poolid, vms_del=remove)
    return jsonify({'status': 'ok', 'poolid': poolid})
