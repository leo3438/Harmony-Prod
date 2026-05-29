# -*- coding: utf-8 -*-
"""
ArmonyProx — API Pools Proxmox.

GET    /<cluster_id>/pools                — liste les pools
POST   /<cluster_id>/pools                — créer un pool
DELETE /<cluster_id>/pools/<poolid>       — supprimer un pool
PUT    /<cluster_id>/pools/<poolid>       — modifier les membres d'un pool (add/remove VMs)
"""

import logging
from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.pools')
bp = Blueprint('pools', __name__)


@bp.route('/<cluster_id>/pools', methods=['GET'])
def list_pools(cluster_id: str):
    """Liste tous les pools Proxmox du cluster."""
    client = mgr.get(cluster_id)
    if not client:
        return jsonify({'error': f'Cluster {cluster_id} non trouvé'}), 404

    try:
        pools = client.pools_list()
        return jsonify(pools)
    except Exception as e:
        logger.error(f'[pools] list {cluster_id}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/pools', methods=['POST'])
def create_pool(cluster_id: str):
    """
    Crée un pool Proxmox.
    Body : poolid (obligatoire), comment (optionnel)
    """
    client = mgr.get(cluster_id)
    if not client:
        return jsonify({'error': f'Cluster {cluster_id} non trouvé'}), 404

    body = request.get_json(silent=True) or {}
    poolid = (body.get('poolid') or '').strip()
    comment = (body.get('comment') or '').strip()

    if not poolid:
        return jsonify({'error': 'poolid est requis'}), 400

    try:
        client.pool_create(poolid, comment=comment)
        logger.info(f'[pools] Pool créé: cluster={cluster_id} poolid={poolid}')
        return jsonify({'status': 'ok', 'poolid': poolid}), 201
    except Exception as e:
        logger.error(f'[pools] create {cluster_id}/{poolid}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/pools/<poolid>', methods=['DELETE'])
def delete_pool(cluster_id: str, poolid: str):
    """Supprime un pool Proxmox."""
    client = mgr.get(cluster_id)
    if not client:
        return jsonify({'error': f'Cluster {cluster_id} non trouvé'}), 404

    try:
        client.pool_delete(poolid)
        logger.info(f'[pools] Pool supprimé: cluster={cluster_id} poolid={poolid}')
        return jsonify({'status': 'deleted'})
    except Exception as e:
        logger.error(f'[pools] delete {cluster_id}/{poolid}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/pools/<poolid>', methods=['PUT'])
def update_pool(cluster_id: str, poolid: str):
    """
    Met à jour les membres d'un pool (ajout ou suppression de VMs).
    Body : vms_add=[vmid, ...] et/ou vms_del=[vmid, ...]
    Note : l'API PVE traite add et delete séparément ; deux appels si nécessaire.
    """
    client = mgr.get(cluster_id)
    if not client:
        return jsonify({'error': f'Cluster {cluster_id} non trouvé'}), 404

    body = request.get_json(silent=True) or {}
    vms_add = body.get('vms_add', [])
    vms_del = body.get('vms_del', [])

    if not vms_add and not vms_del:
        return jsonify({'error': 'vms_add ou vms_del requis'}), 400

    try:
        # Ajout de VMs au pool
        if vms_add:
            client.pool_update(poolid, vms_add=vms_add)
        # Suppression de VMs du pool
        if vms_del:
            client.pool_update(poolid, vms_del=vms_del)
        logger.info(f'[pools] Pool mis à jour: cluster={cluster_id} poolid={poolid}')
        return jsonify({'status': 'ok', 'poolid': poolid})
    except Exception as e:
        logger.error(f'[pools] update {cluster_id}/{poolid}: {e}')
        return jsonify({'error': str(e)}), 500
