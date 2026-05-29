# -*- coding: utf-8 -*-
"""
ArmonyProx — Log viewer (polling HTTP, pas WebSocket pour simplicité).

GET /api/clusters/<cid>/nodes/<node>/<vmtype>/<vmid>/logs
    ?limit=50&since_upid=optional

Note: WebSocket requis flask-sock. On expose une API REST qui stream
les logs de la dernière tâche de la VM.
"""

import logging
import time
import random
from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.logstream')
bp = Blueprint('logstream', __name__, url_prefix='/api/clusters')

DEMO_LOGS = [
    {'t': 0,  'level': 'INFO',  'msg': 'TASK OK'},
    {'t': 1,  'level': 'INFO',  'msg': 'Starting QEMU VM 100'},
    {'t': 2,  'level': 'INFO',  'msg': 'Booting from disk...'},
    {'t': 3,  'level': 'INFO',  'msg': 'Network interface vmbr0 initialized'},
    {'t': 5,  'level': 'INFO',  'msg': 'Cloud-init: no config found'},
    {'t': 7,  'level': 'INFO',  'msg': 'VM started successfully'},
    {'t': 10, 'level': 'WARN',  'msg': 'Memory balloon driver not loaded'},
    {'t': 15, 'level': 'INFO',  'msg': 'Kernel: Linux 5.15.107-2-pve'},
    {'t': 20, 'level': 'INFO',  'msg': 'All services started'},
    {'t': 25, 'level': 'ERROR', 'msg': 'Failed to mount /mnt/backup: Connection refused'},
    {'t': 30, 'level': 'INFO',  'msg': 'SSH daemon listening on port 22'},
]


@bp.route('/<cluster_id>/nodes/<node>/<vmtype>/<int:vmid>/logs', methods=['GET'])
def get_vm_logs(cluster_id: str, node: str, vmtype: str, vmid: int):
    limit = int(request.args.get('limit', 50))
    client = mgr.get(cluster_id)

    if not client:
        return jsonify({'logs': DEMO_LOGS[:limit], 'demo': True})

    try:
        # Get recent tasks for this VM
        tasks = client.get(f'/nodes/{node}/tasks', params={'vmid': vmid, 'limit': 5})
        if not tasks:
            return jsonify({'logs': DEMO_LOGS[:limit], 'demo': True})

        latest_task = tasks[0] if isinstance(tasks, list) else None
        if not latest_task:
            return jsonify({'logs': DEMO_LOGS[:limit], 'demo': True})

        upid = latest_task.get('upid', '')
        if not upid:
            return jsonify({'logs': DEMO_LOGS[:limit], 'demo': True})

        log_data = client.get(f'/nodes/{node}/tasks/{upid}/log', params={'limit': limit})
        logs = []
        for entry in (log_data if isinstance(log_data, list) else []):
            line = entry.get('t', '')
            level = 'ERROR' if 'error' in line.lower() else ('WARN' if 'warn' in line.lower() else 'INFO')
            logs.append({'t': entry.get('n', 0), 'level': level, 'msg': line})

        return jsonify({'logs': logs, 'upid': upid, 'demo': False})
    except Exception as e:
        logger.warning(f'[logstream] {cluster_id}/{node}/{vmtype}/{vmid}: {e}')
        return jsonify({'logs': DEMO_LOGS[:limit], 'demo': True})
