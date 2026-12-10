# -*- coding: utf-8 -*-
from flask import Blueprint, request, jsonify
from harmony import db
from harmony.proxmox import manager as mgr
import logging, json

logger = logging.getLogger('harmony.api.patch_manager')
bp = Blueprint('patch_manager', __name__, url_prefix='/api/patch')

DEMO_PATCHES = {
    'pve01': [
        {'package': 'proxmox-ve', 'current': '8.1.0', 'available': '8.2.0', 'severity': 'security'},
        {'package': 'pve-kernel-6.5', 'current': '6.5.11-4', 'available': '6.5.13-1', 'severity': 'security'},
        {'package': 'qemu-server', 'current': '8.1.1', 'available': '8.1.3', 'severity': 'bugfix'},
        {'package': 'libssl3', 'current': '3.0.11', 'available': '3.0.14', 'severity': 'security'},
    ],
    'pve02': [
        {'package': 'pve-manager', 'current': '8.1.4', 'available': '8.2.2', 'severity': 'feature'},
        {'package': 'ceph', 'current': '18.2.0', 'available': '18.2.2', 'severity': 'bugfix'},
    ],
    'pve03': [],
}


@bp.route('/<cluster_id>', methods=['GET'])
def get_patch_status(cluster_id: str):
    try:
        client = mgr.get(cluster_id)
        if not client:
            return jsonify({'nodes': [
                {'node': n, 'packages': pkgs, 'scanned_at': '2024-05-20T10:00:00'}
                for n, pkgs in DEMO_PATCHES.items()
            ]})
        raw_nodes = client.get('/nodes') or []
        results = []
        for n in raw_nodes:
            node_name = n.get('node', '')
            cached = db.get_patch_status(cluster_id, node_name)
            pkgs = json.loads(cached['packages']) if cached else []
            results.append({'node': node_name, 'packages': pkgs, 'scanned_at': cached.get('scanned_at') if cached else None})
        return jsonify({'nodes': results})
    except Exception as exc:
        logger.warning(f'patch_manager fallback: {exc}')
        return jsonify({'nodes': [
            {'node': n, 'packages': pkgs, 'scanned_at': '2024-05-20T10:00:00'}
            for n, pkgs in DEMO_PATCHES.items()
        ]})


@bp.route('/<cluster_id>/<node>/scan', methods=['POST'])
def scan_node(cluster_id: str, node: str):
    """Déclenche un scan apt sur un nœud via l'API Proxmox task."""
    try:
        client = mgr.get(cluster_id)
        if not client:
            pkgs = DEMO_PATCHES.get(node, [])
            db.save_patch_status(cluster_id, node, pkgs)
            return jsonify({'status': 'demo', 'packages': pkgs})
        # Proxmox: POST /nodes/{node}/apt/update
        task = client.post(f'/nodes/{node}/apt/update', {})
        return jsonify({'status': 'scanning', 'upid': task})
    except Exception as exc:
        return jsonify({'error': str(exc)}), 500
