# -*- coding: utf-8 -*-
"""
Harmony — API Santé des noeuds.

GET /api/clusters/<cid>/nodes/<node>/health
"""

import logging
from flask import Blueprint, jsonify
from harmony.proxmox import manager as mgr
from harmony.api.errors import message, report_errors

logger = logging.getLogger('harmony.api.node_health')
bp = Blueprint('node_health', __name__, url_prefix='/api/clusters')
report_errors(bp)

@bp.route('/<cluster_id>/nodes/<node>/health', methods=['GET'])
def node_health(cluster_id: str, node: str):
    client = mgr.require(cluster_id)
    status = client.node_status(node)
    errors, parts = [], {}
    for key, path in (('disks', 'disks/list'), ('network', 'network')):
        try:
            parts[key] = client.get(f'/nodes/{node}/{path}') or []
        except Exception as exc:
            parts[key] = []
            errors.append(f'{key} : {message(exc)}')
    return jsonify({
        'node': node,
        'status': {
            'cpu': status.get('cpu', 0),
            'memory': status.get('memory', {}),
            'uptime': status.get('uptime', 0),
            'loadavg': status.get('loadavg', [0, 0, 0]),
            'cpuinfo': status.get('cpuinfo', {}),
            'kversion': status.get('kversion', ''),
        },
        **parts,
        'errors': errors,
    })
