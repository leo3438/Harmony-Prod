# -*- coding: utf-8 -*-
"""
ArmonyProx — Capacity Planning.

GET /api/clusters/<cluster_id>/capacity?node=<node>&timeframe=week|month
"""

import logging
from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.capacity')
capacity_bp = Blueprint('capacity', __name__, url_prefix='/api/clusters')


def _get_client(cluster_id):
    client = mgr.get(cluster_id)
    if not client:
        return None, (jsonify({'error': f'Cluster {cluster_id} non connecté'}), 404)
    return client, None


def _linear_trend(values: list) -> dict:
    """Régression linéaire simple pour estimer la tendance."""
    n = len(values)
    if n < 2:
        return {'slope': 0, 'forecast_7d': values[-1] if values else 0, 'trend': 'stable'}
    x = list(range(n))
    mx = sum(x) / n
    my = sum(values) / n
    num = sum((xi - mx) * (yi - my) for xi, yi in zip(x, values))
    den = sum((xi - mx) ** 2 for xi in x)
    slope = num / den if den != 0 else 0
    forecast = values[-1] + slope * 7
    return {
        'slope': round(slope, 6),
        'forecast_7d': round(min(max(forecast, 0), 100), 2),
        'trend': 'up' if slope > 0.001 else 'down' if slope < -0.001 else 'stable',
    }


@capacity_bp.route('/<cluster_id>/capacity', methods=['GET'])
def capacity(cluster_id):
    """Retourne les données RRD + tendance linéaire pour un nœud."""
    client, err = _get_client(cluster_id)
    if err:
        return err

    node = request.args.get('node', '').strip()
    if not node:
        return jsonify({'error': 'Le paramètre "node" est requis'}), 400

    timeframe = request.args.get('timeframe', 'week')
    if timeframe not in ('week', 'month'):
        return jsonify({'error': 'timeframe doit être week ou month'}), 400

    try:
        if timeframe == 'week':
            rrd = client.node_rrddata_week(node)
        else:
            rrd = client.node_rrddata_month(node)

        # Extraire les séries cpu, mem, disk
        cpu_vals = [
            float(p.get('cpu', 0) or 0) * 100
            for p in rrd if p.get('cpu') is not None
        ]
        mem_vals = [
            float(p.get('mem', 0) or 0) / max(float(p.get('maxmem', 1) or 1), 1) * 100
            for p in rrd if p.get('mem') is not None
        ]
        disk_vals = [
            float(p.get('roottotal', 0) or p.get('disk', 0) or 0) /
            max(float(p.get('rootmax', 1) or p.get('maxdisk', 1) or 1), 1) * 100
            for p in rrd if (p.get('roottotal') is not None or p.get('disk') is not None)
        ]

        result = {
            'node': node,
            'timeframe': timeframe,
            'cpu': {
                'data': [round(v, 2) for v in cpu_vals],
                'trend': _linear_trend(cpu_vals) if cpu_vals else {'slope': 0, 'forecast_7d': 0, 'trend': 'stable'},
            },
            'mem': {
                'data': [round(v, 2) for v in mem_vals],
                'trend': _linear_trend(mem_vals) if mem_vals else {'slope': 0, 'forecast_7d': 0, 'trend': 'stable'},
            },
            'disk': {
                'data': [round(v, 2) for v in disk_vals],
                'trend': _linear_trend(disk_vals) if disk_vals else {'slope': 0, 'forecast_7d': 0, 'trend': 'stable'},
            },
        }
        return jsonify(result)
    except Exception as e:
        logger.warning(f'[capacity] {cluster_id}/{node}: {e}')
        return jsonify({'error': str(e)}), 500
