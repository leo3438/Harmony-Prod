# -*- coding: utf-8 -*-
"""
ArmonyProx — API configuration VM/LXC.

GET  /api/clusters/<id>/vms/<type>/<vmid>/config?node=
PUT  /api/clusters/<id>/vms/<type>/<vmid>/config  body: {node, ...fields}
"""

import logging
from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.vmconfig')
bp = Blueprint('vmconfig', __name__, url_prefix='/api/clusters')


def _client(cluster_id):
    c = mgr.get(cluster_id)
    if not c:
        return None, (jsonify({'error': f'Cluster {cluster_id} non connecté'}), 404)
    return c, None


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/config', methods=['GET'])
def get_config(cluster_id, vm_type, vmid):
    client, err = _client(cluster_id)
    if err:
        return err
    node = request.args.get('node', '').strip()
    if not node:
        return jsonify({'error': '"node" requis'}), 400
    try:
        if vm_type == 'qemu':
            cfg = client.qemu_config(node, vmid)
        else:
            cfg = client.lxc_config(node, vmid)
        return jsonify({'config': cfg})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/config', methods=['PUT'])
def update_config(cluster_id, vm_type, vmid):
    client, err = _client(cluster_id)
    if err:
        return err
    body = request.get_json(force=True) or {}
    node = body.pop('node', '').strip()
    if not node:
        return jsonify({'error': '"node" requis'}), 400

    # Champs autorisés (éviter les champs dangereux)
    ALLOWED_QEMU = {'name', 'cores', 'memory', 'balloon', 'description',
                    'onboot', 'startup', 'cpu', 'scsihw', 'tablet', 'agent',
                    'numa', 'hotplug'}
    ALLOWED_LXC  = {'hostname', 'cores', 'memory', 'swap', 'description',
                    'onboot', 'startup', 'unprivileged', 'features'}

    allowed = ALLOWED_QEMU if vm_type == 'qemu' else ALLOWED_LXC
    fields  = {k: v for k, v in body.items() if k in allowed}

    if not fields:
        return jsonify({'error': 'Aucun champ valide fourni'}), 400

    try:
        client.vm_config_update(node, vm_type, vmid, **fields)
        logger.info(f'[vmconfig] {cluster_id}/{vm_type}/{vmid} updated: {list(fields.keys())}')
        return jsonify({'ok': True, 'updated': list(fields.keys())})
    except Exception as e:
        logger.warning(f'[vmconfig] update error: {e}')
        return jsonify({'error': str(e)}), 500
