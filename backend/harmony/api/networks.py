# -*- coding: utf-8 -*-
"""
Harmony — API Réseau.

GET /api/clusters/<cluster_id>/nodes/<node>/networks                          — interfaces réseau du nœud
GET /api/clusters/<cluster_id>/vms/<vm_type>/<vmid>/networks?node=<node>     — interfaces réseau de la VM
"""

import logging
from flask import Blueprint, jsonify, request
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.api.networks')
bp = Blueprint('networks', __name__, url_prefix='/api/clusters')


@bp.route('/<cluster_id>/nodes/<node>/networks', methods=['GET'])
def node_networks(cluster_id: str, node: str):
    """
    Liste toutes les interfaces réseau d'un nœud Proxmox.
    """
    client = mgr.get(cluster_id)
    if not client:
        return jsonify({'error': f'Cluster {cluster_id} non trouvé'}), 404

    try:
        networks = client.node_networks(node)
        return jsonify(networks)
    except Exception as e:
        logger.error(f'[networks] node_networks {cluster_id}/{node}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/networks', methods=['GET'])
def vm_networks(cluster_id: str, vm_type: str, vmid: int):
    """
    Retourne les interfaces réseau d'une VM ou d'un container.
    Paramètre query : node (obligatoire)
    """
    client = mgr.get(cluster_id)
    if not client:
        return jsonify({'error': f'Cluster {cluster_id} non trouvé'}), 404

    node = request.args.get('node', '').strip()
    if not node:
        return jsonify({'error': 'Paramètre node requis'}), 400

    if vm_type not in ('qemu', 'lxc'):
        return jsonify({'error': 'vm_type doit être qemu ou lxc'}), 400

    try:
        networks = client.vm_networks(node, vm_type, vmid)
        return jsonify(networks)
    except Exception as e:
        logger.error(f'[networks] vm_networks {cluster_id}/{node}/{vm_type}/{vmid}: {e}')
        return jsonify({'error': str(e)}), 500
