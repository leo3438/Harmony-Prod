# -*- coding: utf-8 -*-
"""
ArmonyProx — API Recherche globale.

GET /api/search?q=xxx&cluster=optional
Cherche dans toutes les VMs de tous les clusters.
"""

import logging
from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr
from armony import db

logger = logging.getLogger('armony.api.search')
bp = Blueprint('search', __name__, url_prefix='/api')

DEMO_RESULTS = [
    {'type': 'vm',   'id': '100', 'name': 'nginx-prod',    'cluster_id': 'demo', 'node': 'pve01', 'status': 'running', 'vmtype': 'qemu'},
    {'type': 'vm',   'id': '101', 'name': 'postgres-db',   'cluster_id': 'demo', 'node': 'pve01', 'status': 'running', 'vmtype': 'qemu'},
    {'type': 'vm',   'id': '102', 'name': 'k8s-master',    'cluster_id': 'demo', 'node': 'pve02', 'status': 'running', 'vmtype': 'qemu'},
    {'type': 'vm',   'id': '103', 'name': 'k8s-worker-01', 'cluster_id': 'demo', 'node': 'pve02', 'status': 'running', 'vmtype': 'qemu'},
    {'type': 'vm',   'id': '200', 'name': 'nginx-ct',      'cluster_id': 'demo', 'node': 'pve01', 'status': 'running', 'vmtype': 'lxc'},
    {'type': 'node', 'id': 'pve01', 'name': 'pve01',       'cluster_id': 'demo', 'node': 'pve01', 'status': 'online',  'vmtype': None},
    {'type': 'node', 'id': 'pve02', 'name': 'pve02',       'cluster_id': 'demo', 'node': 'pve02', 'status': 'online',  'vmtype': None},
    {'type': 'node', 'id': 'pve03', 'name': 'pve03',       'cluster_id': 'demo', 'node': 'pve03', 'status': 'offline', 'vmtype': None},
]


@bp.route('/search', methods=['GET'])
def search():
    q = (request.args.get('q') or '').strip().lower()
    cluster_filter = request.args.get('cluster', '').strip()

    if not q:
        return jsonify({'results': []})

    results = []
    clusters = db.load_all_clusters()

    try:
        for cluster in clusters:
            cid = cluster['id']
            if cluster_filter and cid != cluster_filter:
                continue
            client = mgr.get(cid)
            if not client:
                continue
            try:
                # Search VMs
                vms = client.get_vms()
                for vm in vms:
                    name = str(vm.get('name', '')).lower()
                    vmid = str(vm.get('vmid', ''))
                    if q in name or q in vmid:
                        results.append({
                            'type': 'vm',
                            'id': vmid,
                            'name': vm.get('name', f'VM {vmid}'),
                            'cluster_id': cid,
                            'node': vm.get('node', ''),
                            'status': vm.get('status', 'unknown'),
                            'vmtype': vm.get('type', 'qemu'),
                        })
                # Search nodes
                nodes = client.get_nodes()
                for node in nodes:
                    node_name = str(node.get('node', '')).lower()
                    if q in node_name:
                        results.append({
                            'type': 'node',
                            'id': node.get('node', ''),
                            'name': node.get('node', ''),
                            'cluster_id': cid,
                            'node': node.get('node', ''),
                            'status': node.get('status', 'unknown'),
                            'vmtype': None,
                        })
            except Exception as e:
                logger.debug(f'[search] Cluster {cid}: {e}')
    except Exception as e:
        logger.warning(f'[search] Fallback demo: {e}')
        # Fallback demo
        results = [r for r in DEMO_RESULTS if q in r['name'].lower() or q in r['id'].lower()]

    if not results and not clusters:
        results = [r for r in DEMO_RESULTS if q in r['name'].lower() or q in r['id'].lower()]

    return jsonify({'results': results[:50]})
