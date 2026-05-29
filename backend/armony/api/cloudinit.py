# -*- coding: utf-8 -*-
"""
ArmonyProx — Cloud-init éditeur.

GET  /api/clusters/<cluster_id>/vms/qemu/<vmid>/cloudinit?node=<node>
PUT  /api/clusters/<cluster_id>/vms/qemu/<vmid>/cloudinit
POST /api/clusters/<cluster_id>/vms/qemu/<vmid>/cloudinit/regenerate?node=<node>
"""

import logging
from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.cloudinit')
cloudinit_bp = Blueprint('cloudinit', __name__, url_prefix='/api/clusters')


def _get_client(cluster_id):
    client = mgr.get(cluster_id)
    if not client:
        return None, (jsonify({'error': f'Cluster {cluster_id} non connecté'}), 404)
    return client, None


@cloudinit_bp.route('/<cluster_id>/vms/qemu/<int:vmid>/cloudinit', methods=['GET'])
def get_cloudinit(cluster_id, vmid):
    """Récupère les paramètres cloud-init d'une VM QEMU."""
    client, err = _get_client(cluster_id)
    if err:
        return err

    node = request.args.get('node', '').strip()
    if not node:
        return jsonify({'error': 'Le paramètre "node" est requis'}), 400

    try:
        data = client.vm_cloudinit_get(node, vmid)
        return jsonify(data)
    except Exception as e:
        logger.warning(f'[cloudinit] GET {cluster_id}/{vmid}: {e}')
        return jsonify({'error': str(e)}), 500


@cloudinit_bp.route('/<cluster_id>/vms/qemu/<int:vmid>/cloudinit', methods=['PUT'])
def update_cloudinit(cluster_id, vmid):
    """Met à jour les paramètres cloud-init d'une VM QEMU."""
    client, err = _get_client(cluster_id)
    if err:
        return err

    body = request.get_json(silent=True) or {}
    node = body.pop('node', '').strip()
    if not node:
        return jsonify({'error': 'Le champ "node" est requis'}), 400

    allowed_fields = {'ciuser', 'cipassword', 'sshkeys', 'ipconfig0',
                      'ipconfig1', 'nameserver', 'searchdomain', 'cicustom'}
    fields = {k: v for k, v in body.items() if k in allowed_fields}
    if not fields:
        return jsonify({'error': 'Aucun champ cloud-init valide fourni'}), 400

    try:
        client.vm_cloudinit_update(node, vmid, **fields)
        return jsonify({'status': 'ok'})
    except Exception as e:
        logger.warning(f'[cloudinit] PUT {cluster_id}/{vmid}: {e}')
        return jsonify({'error': str(e)}), 500


@cloudinit_bp.route('/<cluster_id>/vms/qemu/<int:vmid>/cloudinit/regenerate', methods=['POST'])
def regenerate_cloudinit(cluster_id, vmid):
    """Force la régénération du CD cloud-init."""
    client, err = _get_client(cluster_id)
    if err:
        return err

    node = request.args.get('node', '').strip()
    if not node:
        return jsonify({'error': 'Le paramètre "node" est requis'}), 400

    try:
        result = client.vm_cloudinit_regenerate(node, vmid)
        return jsonify({'status': 'ok', 'upid': result})
    except Exception as e:
        logger.warning(f'[cloudinit] regenerate {cluster_id}/{vmid}: {e}')
        return jsonify({'error': str(e)}), 500
