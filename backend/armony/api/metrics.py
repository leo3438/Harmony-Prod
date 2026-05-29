# -*- coding: utf-8 -*-
"""
ArmonyProx — API métriques temps-réel.

GET /api/metrics/cluster/<id>/nodes      séries CPU+RAM pour tous les noeuds
GET /api/metrics/cluster/<id>/node/<n>   séries complètes d'un noeud
GET /api/metrics/cluster/<id>/vm/<vmid>  séries d'une VM/CT
GET /api/metrics/summary                 dernier point par cluster
"""

import threading
from collections import deque
from typing import Dict, Deque

from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

bp = Blueprint('metrics', __name__, url_prefix='/api/metrics')

RING = 480  # ~2h à 15s
_store: Dict[str, Dict[str, Deque]] = {}
_lock = threading.Lock()


def push(cluster_id: str, key: str, ts: float, value):
    with _lock:
        if cluster_id not in _store:
            _store[cluster_id] = {}
        if key not in _store[cluster_id]:
            _store[cluster_id][key] = deque(maxlen=RING)
        _store[cluster_id][key].append({'ts': int(ts * 1000), 'v': value})


def series(cluster_id: str, key: str, n: int = None) -> list:
    with _lock:
        buf = _store.get(cluster_id, {}).get(key)
        data = list(buf) if buf else []
    return data[-n:] if n else data


@bp.route('/cluster/<cluster_id>/nodes', methods=['GET'])
def cluster_nodes(cluster_id):
    points = int(request.args.get('points', 60))
    client = mgr.get(cluster_id)
    if not client:
        return jsonify({'error': 'Cluster non connecté'}), 404
    try:
        nodes = [n['node'] for n in (client.nodes() or [])]
    except Exception as e:
        return jsonify({'error': str(e)}), 500
    return jsonify({
        n: {
            'cpu':    series(cluster_id, f'node:{n}:cpu', points),
            'mem':    series(cluster_id, f'node:{n}:mem', points),
            'netin':  series(cluster_id, f'node:{n}:netin', points),
            'netout': series(cluster_id, f'node:{n}:netout', points),
        }
        for n in nodes
    })


@bp.route('/cluster/<cluster_id>/node/<node>', methods=['GET'])
def node_metrics(cluster_id, node):
    points = int(request.args.get('points', 120))
    keys = ['cpu', 'mem', 'netin', 'netout', 'diskread', 'diskwrite']
    return jsonify({k: series(cluster_id, f'node:{node}:{k}', points) for k in keys})


@bp.route('/cluster/<cluster_id>/vm/<int:vmid>', methods=['GET'])
def vm_metrics(cluster_id, vmid):
    points = int(request.args.get('points', 120))
    keys = ['cpu', 'mem', 'netin', 'netout', 'diskread', 'diskwrite']
    return jsonify({k: series(cluster_id, f'vm:{vmid}:{k}', points) for k in keys})


@bp.route('/summary', methods=['GET'])
def summary():
    result = {}
    for cid, client in mgr.all_clients().items():
        try:
            nodes = [n['node'] for n in (client.nodes() or [])]
        except Exception:
            nodes = []
        result[cid] = {
            n: {
                'cpu': (series(cid, f'node:{n}:cpu', 1) or [{}])[-1].get('v'),
                'mem': (series(cid, f'node:{n}:mem', 1) or [{}])[-1].get('v'),
            }
            for n in nodes
        }
    return jsonify(result)
