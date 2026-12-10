# -*- coding: utf-8 -*-
from flask import Blueprint, jsonify
from harmony.api.errors import message, report_errors
from harmony.proxmox import manager as mgr

bp = Blueprint('patch_manager', __name__, url_prefix='/api/patch')
report_errors(bp)

@bp.route('/<cluster_id>', methods=['GET'])
def get_patch_status(cluster_id: str):
    """Mises à jour en attente, d'après le dernier relevé apt de chaque nœud."""
    client = mgr.require(cluster_id)
    results = []
    for n in client.nodes():
        node = n.get('node', '')
        try:
            if n.get('status') != 'online':
                raise RuntimeError('Nœud hors ligne')
            results.append({'node': node, 'error': None, 'packages': [{
                'package': p.get('Package', ''),
                'current': p.get('OldVersion', ''),
                'available': p.get('Version', ''),
                'origin': p.get('Origin', ''),
            } for p in client.get(f'/nodes/{node}/apt/update') or []]})
        except Exception as exc:
            results.append({'node': node, 'error': message(exc), 'packages': []})
    return jsonify({'nodes': results})


@bp.route('/<cluster_id>/<node>/scan', methods=['POST'])
def scan_node(cluster_id: str, node: str):
    """Lance « apt update » sur un nœud, par une tâche Proxmox."""
    upid = mgr.require(cluster_id).post(f'/nodes/{node}/apt/update', {})
    return jsonify({'status': 'scanning', 'upid': upid})
