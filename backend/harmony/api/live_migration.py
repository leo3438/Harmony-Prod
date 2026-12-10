# -*- coding: utf-8 -*-
"""
Harmony — API migration live (intra-cluster).

GET  /api/clusters/<cid>/vms/<vm_type>/<vmid>/migrate/check
       params: node (requis), target (requis)
       Vérifie les préconditions de migration.
       Retourne: {"allowed": true|false, "running": bool, "nodes": [...], ...}

POST /api/clusters/<cid>/vms/<vm_type>/<vmid>/migrate
       body: {"node": "pve", "target": "pve2", "online": true,
              "storage": "local-lvm", "bwlimit": 0}
       Lance la migration live.
       Retourne: {"upid": "..."}
"""

import logging
from flask import Blueprint, jsonify, request
from harmony.api.rolling_update import _wait_task
from harmony.events import emitter
from harmony.proxmox import manager as mgr
from harmony.proxmox.client import PveApiError

logger = logging.getLogger('harmony.api.live_migration')
bp = Blueprint('live_migration', __name__, url_prefix='/api/clusters')


@bp.route('/<cid>/vms/<vm_type>/<int:vmid>/migrate/check', methods=['GET'])
def migrate_check(cid, vm_type, vmid):
    client = mgr.get(cid)
    if not client:
        return jsonify({'error': 'Cluster introuvable'}), 404

    if vm_type not in ('qemu', 'lxc'):
        return jsonify({'error': 'vm_type doit être qemu ou lxc'}), 400

    node = request.args.get('node', '').strip()
    target = request.args.get('target', '').strip()
    if not node:
        return jsonify({'error': '"node" requis'}), 400
    if not target:
        return jsonify({'error': '"target" requis'}), 400

    try:
        if vm_type == 'qemu':
            result = client.qemu_migrate_check(node, vmid, target)
        else:
            result = client.lxc_migrate_check(node, vmid, target)

        # Normaliser la réponse
        allowed = 'error' not in result
        return jsonify({
            'allowed': allowed,
            'running': bool(result.get('running', False)),
            'nodes':   result.get('nodes', []),
            'raw':     result,
        })
    except Exception as e:
        logger.warning(f'migrate_check {cid}/{vm_type}/{vmid}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cid>/vms/<vm_type>/<int:vmid>/migrate', methods=['POST'])
def migrate(cid, vm_type, vmid):
    client = mgr.get(cid)
    if not client:
        return jsonify({'error': 'Cluster introuvable'}), 404

    if vm_type not in ('qemu', 'lxc'):
        return jsonify({'error': 'vm_type doit être qemu ou lxc'}), 400

    body    = request.get_json(silent=True) or {}
    node    = body.get('node', '').strip()
    target  = body.get('target', '').strip()
    online  = bool(body.get('online', True))
    storage = body.get('storage', '')
    bwlimit = body.get('bwlimit', 0)

    if not node:
        return jsonify({'error': '"node" requis'}), 400
    if not target:
        return jsonify({'error': '"target" requis'}), 400

    try:
        opts = {}
        if storage:
            opts['storage'] = storage
        if bwlimit:
            opts['bwlimit'] = int(bwlimit)

        if vm_type == 'qemu':
            upid = client.qemu_migrate(node, vmid, target, online=online, **opts)
        else:
            # LXC migration utilise restart au lieu de online
            upid = client.lxc_migrate(node, vmid, target, restart=online, **opts)

        logger.info(f'Migration lancée: {vm_type}/{vmid}@{node} -> {target}')
        emitter.emit_migration(lambda: _wait_task(client, node, upid),
                               {'cluster_id': cid, 'node': node, 'vmid': vmid, 'target_node': target})
        return jsonify({'upid': upid})
    except PveApiError as e:
        logger.warning(f'migrate PVE error {cid}/{vm_type}/{vmid}: {e}')
        return jsonify({'error': str(e)}), e.status
    except Exception as e:
        logger.warning(f'migrate {cid}/{vm_type}/{vmid}: {e}')
        return jsonify({'error': str(e)}), 500
