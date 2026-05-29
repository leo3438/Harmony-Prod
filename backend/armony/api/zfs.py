# -*- coding: utf-8 -*-
"""
ArmonyProx — ZFS Manager.

GET /api/clusters/<cluster_id>/nodes/<node>/zfs
GET /api/clusters/<cluster_id>/nodes/<node>/zfs/<name>
"""

import logging
from flask import Blueprint, jsonify
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.zfs')
zfs_bp = Blueprint('zfs', __name__, url_prefix='/api/clusters')


def _get_client(cluster_id):
    client = mgr.get(cluster_id)
    if not client:
        return None, (jsonify({'error': f'Cluster {cluster_id} non connecté'}), 404)
    return client, None


@zfs_bp.route('/<cluster_id>/nodes/<node>/zfs', methods=['GET'])
def zfs_list(cluster_id, node):
    """Liste les pools ZFS du nœud."""
    client, err = _get_client(cluster_id)
    if err:
        return err
    try:
        return jsonify(client.zfs_list(node))
    except Exception as e:
        logger.warning(f'[zfs] list {cluster_id}/{node}: {e}')
        return jsonify({'error': str(e)}), 500


@zfs_bp.route('/<cluster_id>/nodes/<node>/zfs/<name>', methods=['GET'])
def zfs_pool_detail(cluster_id, node, name):
    """Retourne le détail d'un pool ZFS."""
    client, err = _get_client(cluster_id)
    if err:
        return err
    try:
        return jsonify(client.zfs_pool_detail(node, name))
    except Exception as e:
        logger.warning(f'[zfs] detail {cluster_id}/{node}/{name}: {e}')
        return jsonify({'error': str(e)}), 500
