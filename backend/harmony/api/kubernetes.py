# -*- coding: utf-8 -*-
"""
Harmony — API Kubernetes sur Proxmox.

GET    /api/clusters/<cid>/kubernetes/clusters
POST   /api/clusters/<cid>/kubernetes/clusters
GET    /api/clusters/<cid>/kubernetes/clusters/<kid>/nodes
GET    /api/clusters/<cid>/kubernetes/clusters/<kid>/pods
DELETE /api/clusters/<cid>/kubernetes/clusters/<kid>
"""

import logging
import uuid
from flask import Blueprint, jsonify, request
from harmony import db, trust
from harmony.api.errors import report_errors

logger = logging.getLogger('harmony.api.kubernetes')
bp = Blueprint('kubernetes', __name__, url_prefix='/api/clusters')
report_errors(bp)

def _call_k8s_api(api_url: str, token: str, path: str):
    """Appelle l'API Kubernetes via requests + Bearer token."""
    try:
        import requests
        headers = {'Authorization': f'Bearer {token}', 'Accept': 'application/json'}
        url = f'{api_url.rstrip("/")}{path}'
        resp = trust.pin(requests.Session()).get(url, headers=headers, timeout=10)
        resp.raise_for_status()
        return resp.json()
    except Exception as e:
        raise RuntimeError(f'Erreur API K8s: {e}') from e


@bp.route('/<cluster_id>/kubernetes/clusters', methods=['GET'])
def list_k8s_clusters(cluster_id: str):
    # Ni le jeton ni le kubeconfig ne sortent du serveur
    return jsonify({'clusters': [
        {k: v for k, v in c.items() if k not in ('token', 'kubeconfig')}
        for c in db.load_k8s_clusters(cluster_id)]})


@bp.route('/<cluster_id>/kubernetes/clusters', methods=['POST'])
def create_k8s_cluster(cluster_id: str):
    body = request.get_json(silent=True) or {}
    name = body.get('name', '').strip()
    api_url = body.get('api_url', '').strip()
    if not name or not api_url:
        return jsonify({'error': 'name et api_url sont requis'}), 400

    import json as _json
    kid = str(uuid.uuid4())
    record = {
        'id': kid,
        'cluster_id': cluster_id,
        'name': name,
        'api_url': api_url,
        'token': body.get('token', ''),
        'kubeconfig': body.get('kubeconfig', ''),
        'vm_ids': _json.dumps(body.get('vm_ids', [])),
    }
    try:
        db.save_k8s_cluster(record)
        return jsonify({'status': 'ok', 'id': kid}), 201
    except Exception as e:
        logger.warning(f'[kubernetes] create_cluster: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/kubernetes/clusters/<kid>/nodes', methods=['GET'])
def k8s_nodes(cluster_id: str, kid: str):
    k8s = db.get_k8s_cluster(kid)
    if not k8s:
        return jsonify({'error': 'Cluster Kubernetes inconnu'}), 404
    data = _call_k8s_api(k8s['api_url'], k8s.get('token', ''), '/api/v1/nodes')
    nodes = []
    for item in data.get('items', []):
        meta = item.get('metadata', {})
        labels = meta.get('labels', {})
        status_conditions = item.get('status', {}).get('conditions', [])
        ready = next((c for c in status_conditions if c.get('type') == 'Ready'), {})
        role = 'control-plane' if 'node-role.kubernetes.io/control-plane' in labels else 'worker'
        nodes.append({
            'name': meta.get('name', ''),
            'status': 'Ready' if ready.get('status') == 'True' else 'NotReady',
            'role': role,
            'version': item.get('status', {}).get('nodeInfo', {}).get('kubeletVersion', ''),
            'os': item.get('status', {}).get('nodeInfo', {}).get('osImage', ''),
        })
    return jsonify({'nodes': nodes})


@bp.route('/<cluster_id>/kubernetes/clusters/<kid>/pods', methods=['GET'])
def k8s_pods(cluster_id: str, kid: str):
    k8s = db.get_k8s_cluster(kid)
    if not k8s:
        return jsonify({'error': 'Cluster Kubernetes inconnu'}), 404
    data = _call_k8s_api(k8s['api_url'], k8s.get('token', ''), '/api/v1/pods')
    pods = []
    for item in data.get('items', []):
        meta = item.get('metadata', {})
        status = item.get('status', {})
        containers = item.get('spec', {}).get('containers', [])
        image = containers[0].get('image', '') if containers else ''
        pods.append({
            'name': meta.get('name', ''),
            'namespace': meta.get('namespace', 'default'),
            'status': status.get('phase', 'Unknown'),
            'node': item.get('spec', {}).get('nodeName', ''),
            'image': image,
        })
    return jsonify({'pods': pods})


@bp.route('/<cluster_id>/kubernetes/clusters/<kid>', methods=['DELETE'])
def delete_k8s_cluster(cluster_id: str, kid: str):
    try:
        db.delete_k8s_cluster(kid)
        return jsonify({'status': 'deleted'})
    except Exception as e:
        logger.warning(f'[kubernetes] delete {kid}: {e}')
        return jsonify({'error': str(e)}), 500
