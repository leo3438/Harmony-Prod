# -*- coding: utf-8 -*-
"""
ArmonyProx — API RRD (données historiques).

GET /api/clusters/<id>/nodes/<node>/rrd?timeframe=hour|day|week|month|year
GET /api/clusters/<id>/vms/<type>/<vmid>/rrd?node=<node>&timeframe=hour
"""

from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

bp = Blueprint('rrd', __name__, url_prefix='/api/clusters')


def _client(cluster_id):
    c = mgr.get(cluster_id)
    if not c:
        return None, (jsonify({'error': f'Cluster {cluster_id} non connecté'}), 404)
    return c, None


@bp.route('/<cluster_id>/nodes/<node>/rrd', methods=['GET'])
def node_rrd(cluster_id, node):
    client, err = _client(cluster_id)
    if err:
        return err
    timeframe = request.args.get('timeframe', 'hour')
    cf        = request.args.get('cf', 'AVERAGE')
    try:
        data = client.node_rrddata(node, timeframe, cf)
        return jsonify({'data': data, 'node': node, 'timeframe': timeframe})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/rrd', methods=['GET'])
def vm_rrd(cluster_id, vm_type, vmid):
    client, err = _client(cluster_id)
    if err:
        return err
    node      = request.args.get('node', '').strip()
    timeframe = request.args.get('timeframe', 'hour')
    cf        = request.args.get('cf', 'AVERAGE')
    if not node:
        return jsonify({'error': '"node" requis'}), 400
    try:
        data = client.vm_rrddata(node, vm_type, vmid, timeframe, cf)
        return jsonify({'data': data, 'vmid': vmid, 'timeframe': timeframe})
    except Exception as e:
        return jsonify({'error': str(e)}), 500
