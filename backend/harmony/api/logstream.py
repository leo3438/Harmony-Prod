# -*- coding: utf-8 -*-
"""
Harmony — Log viewer (polling HTTP, pas WebSocket pour simplicité).

GET /api/clusters/<cid>/nodes/<node>/<vmtype>/<vmid>/logs
    ?limit=50&since_upid=optional

Note: WebSocket requis flask-sock. On expose une API REST qui stream
les logs de la dernière tâche de la VM.
"""

import logging
from flask import Blueprint, jsonify, request
from harmony.proxmox import manager as mgr
from harmony.api.errors import report_errors

logger = logging.getLogger('harmony.api.logstream')
bp = Blueprint('logstream', __name__, url_prefix='/api/clusters')
report_errors(bp)

@bp.route('/<cluster_id>/nodes/<node>/<vmtype>/<int:vmid>/logs', methods=['GET'])
def get_vm_logs(cluster_id: str, node: str, vmtype: str, vmid: int):
    limit = int(request.args.get('limit', 50))
    client = mgr.require(cluster_id)
    tasks = client.get(f'/nodes/{node}/tasks', params={'vmid': vmid, 'limit': 5}) or []
    if not tasks:
        return jsonify({'logs': [], 'upid': None})
    upid = tasks[0]['upid']
    logs = []
    for entry in client.get(f'/nodes/{node}/tasks/{upid}/log', params={'limit': limit}) or []:
        line = entry.get('t', '')
        level = 'ERROR' if 'error' in line.lower() else ('WARN' if 'warn' in line.lower() else 'INFO')
        logs.append({'t': entry.get('n', 0), 'level': level, 'msg': line})
    return jsonify({'logs': logs, 'upid': upid})
