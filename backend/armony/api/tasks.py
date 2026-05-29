# -*- coding: utf-8 -*-
"""
ArmonyProx — API tâches PVE.

GET /api/clusters/<id>/nodes/<node>/tasks
      ?limit=<n>   (défaut 50)
      ?vmid=<id>   (filtrer par VM)
      ?typefilter=<type>  (qmstart, qmstop, …)
GET /api/clusters/<id>/nodes/<node>/tasks/<path:upid>/status
GET /api/clusters/<id>/nodes/<node>/tasks/<path:upid>/log
      ?start=<n>   (ligne de départ, défaut 0)
      ?limit=<n>   (nb lignes, défaut 200)
"""

import logging
from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.tasks')
bp = Blueprint('tasks', __name__, url_prefix='/api/clusters')


def _client(cluster_id):
    c = mgr.get(cluster_id)
    if not c:
        return None, (jsonify({'error': f'Cluster {cluster_id} non connecté'}), 404)
    return c, None


@bp.route('/<cluster_id>/nodes/<node>/tasks', methods=['GET'])
def list_tasks(cluster_id, node):
    client, err = _client(cluster_id)
    if err:
        return err
    limit      = int(request.args.get('limit', 50))
    vmid       = request.args.get('vmid', type=int)
    typefilter = request.args.get('typefilter', '').strip() or None
    try:
        params = {'limit': limit}
        if vmid:       params['vmid']       = vmid
        if typefilter: params['typefilter'] = typefilter
        tasks = client._get(f'/nodes/{node}/tasks', params) or []
        return jsonify({'tasks': tasks})
    except Exception as e:
        logger.warning(f'list_tasks {cluster_id}/{node}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/nodes/<node>/tasks/<path:upid>/status', methods=['GET'])
def task_status(cluster_id, node, upid):
    client, err = _client(cluster_id)
    if err:
        return err
    try:
        status = client.task_status(node, upid)
        return jsonify({'status': status})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/nodes/<node>/tasks/<path:upid>/log', methods=['GET'])
def task_log(cluster_id, node, upid):
    client, err = _client(cluster_id)
    if err:
        return err
    start = int(request.args.get('start', 0))
    limit = int(request.args.get('limit', 200))
    try:
        lines = client._get(f'/nodes/{node}/tasks/{upid}/log',
                            {'start': start, 'limit': limit}) or []
        return jsonify({'log': lines, 'start': start})
    except Exception as e:
        return jsonify({'error': str(e)}), 500
