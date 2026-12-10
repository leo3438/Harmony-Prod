# -*- coding: utf-8 -*-
"""
Harmony — API bulk actions sur plusieurs VMs/LXC.

POST /api/clusters/<cid>/vms/bulk-action
  body JSON: {
    "action": "start|stop|shutdown|reboot|snapshot",
    "vms": [{"vmid": 100, "node": "pve", "type": "qemu"}, ...],
    "snap_name": "snap1"   (requis uniquement pour action=snapshot)
  }
  Retourne: {"results": [{"vmid": 100, "ok": true, "upid": "..."}, ...]}
"""

import logging
from flask import Blueprint, jsonify, request
from harmony.events import emitter
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.api.bulk')
bp = Blueprint('bulk', __name__, url_prefix='/api/clusters')

VALID_ACTIONS = {'start', 'stop', 'shutdown', 'reboot', 'snapshot'}


@bp.route('/<cid>/vms/bulk-action', methods=['POST'])
def bulk_action(cid):
    client = mgr.get(cid)
    if not client:
        return jsonify({'error': 'Cluster introuvable'}), 404

    body = request.get_json(silent=True) or {}
    action = body.get('action', '').strip()
    vms = body.get('vms', [])
    snap_name = body.get('snap_name', '')

    if not action or action not in VALID_ACTIONS:
        return jsonify({'error': f'action invalide (valeurs: {", ".join(VALID_ACTIONS)})'}), 400
    if not isinstance(vms, list) or not vms:
        return jsonify({'error': '"vms" doit être une liste non vide'}), 400
    if action == 'snapshot' and not snap_name:
        return jsonify({'error': '"snap_name" requis pour action=snapshot'}), 400

    results = []
    for vm in vms:
        vmid = vm.get('vmid')
        node = vm.get('node', '')
        vm_type = vm.get('type', 'qemu')
        try:
            if action == 'snapshot':
                upid = client.vm_snapshot_create(node, vm_type, int(vmid), snap_name)
            else:
                upid = client.vm_action(node, vm_type, int(vmid), action)
            results.append({'vmid': vmid, 'ok': True, 'upid': upid})
            emitter.emit_vm(action, cid, node, vm_type, vmid)
        except Exception as e:
            logger.warning(f'bulk_action {action} {vm_type}/{vmid}@{node}: {e}')
            results.append({'vmid': vmid, 'ok': False, 'error': str(e)})

    return jsonify({'results': results})
