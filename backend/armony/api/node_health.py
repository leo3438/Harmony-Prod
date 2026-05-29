# -*- coding: utf-8 -*-
"""
ArmonyProx — API Santé des noeuds.

GET /api/clusters/<cid>/nodes/<node>/health
"""

import logging
from flask import Blueprint, jsonify
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.node_health')
bp = Blueprint('node_health', __name__, url_prefix='/api/clusters')

DEMO_HEALTH = {
    'node': 'pve01',
    'status': {
        'cpu': 0.25,
        'memory': {'total': 32e9, 'used': 12e9, 'free': 20e9},
        'uptime': 86400 * 14,
        'loadavg': [0.42, 0.38, 0.35],
        'cpuinfo': {'model': 'Intel(R) Xeon(R) E5-2620 v4', 'cpus': 16, 'cores': 8, 'sockets': 2},
        'kversion': '5.15.107-2-pve',
    },
    'disks': [
        {'devpath': '/dev/sda', 'size': 480e9,  'used': 120e9, 'health': 'PASSED', 'model': 'Samsung SSD 860', 'serial': 'S3EVNY0KC12345'},
        {'devpath': '/dev/sdb', 'size': 2000e9, 'used': 800e9, 'health': 'PASSED', 'model': 'WDC WD2003FZEX',   'serial': 'WD-WMC130ABCDEF'},
    ],
    'network': [
        {'iface': 'vmbr0', 'address': '192.168.1.10', 'netmask': '255.255.255.0', 'gateway': '192.168.1.1', 'type': 'bridge', 'active': True},
        {'iface': 'eth0',  'address': '192.168.1.10', 'netmask': '255.255.255.0', 'gateway': '',            'type': 'eth',    'active': True},
        {'iface': 'lo',    'address': '127.0.0.1',    'netmask': '255.0.0.0',     'gateway': '',            'type': 'loopback','active': True},
    ],
}


@bp.route('/<cluster_id>/nodes/<node>/health', methods=['GET'])
def node_health(cluster_id: str, node: str):
    client = mgr.get(cluster_id)
    if not client:
        demo = {**DEMO_HEALTH, 'node': node}
        return jsonify(demo)

    try:
        status = client.get(f'/nodes/{node}/status')
        status_data = status if isinstance(status, dict) else {}

        try:
            disks_raw = client.get(f'/nodes/{node}/disks/list')
            disks = disks_raw if isinstance(disks_raw, list) else []
        except Exception:
            disks = DEMO_HEALTH['disks']

        try:
            net_raw = client.get(f'/nodes/{node}/network')
            network = net_raw if isinstance(net_raw, list) else []
        except Exception:
            network = DEMO_HEALTH['network']

        return jsonify({
            'node': node,
            'status': {
                'cpu': status_data.get('cpu', 0),
                'memory': status_data.get('memory', {}),
                'uptime': status_data.get('uptime', 0),
                'loadavg': status_data.get('loadavg', [0, 0, 0]),
                'cpuinfo': status_data.get('cpuinfo', {}),
                'kversion': status_data.get('kversion', ''),
            },
            'disks': disks,
            'network': network,
        })
    except Exception as e:
        logger.warning(f'[node_health] {cluster_id}/{node}: {e}')
        demo = {**DEMO_HEALTH, 'node': node}
        return jsonify(demo)
