# -*- coding: utf-8 -*-
"""
ArmonyProx — API Kubernetes sur Proxmox.

GET    /api/clusters/<cid>/kubernetes/clusters
POST   /api/clusters/<cid>/kubernetes/clusters
GET    /api/clusters/<cid>/kubernetes/clusters/<kid>/nodes
GET    /api/clusters/<cid>/kubernetes/clusters/<kid>/pods
DELETE /api/clusters/<cid>/kubernetes/clusters/<kid>
"""

import logging
import uuid
from flask import Blueprint, jsonify, request
from armony import db

logger = logging.getLogger('armony.api.kubernetes')
bp = Blueprint('kubernetes', __name__, url_prefix='/api/clusters')

DEMO_K8S_CLUSTERS = [
    {'id': 'k8s-demo-1', 'name': 'prod-k8s', 'cluster_id': 'demo', 'api_url': 'https://192.168.1.50:6443', 'vm_ids': [102, 103, 104]},
]

DEMO_K8S_NODES = [
    {'name': 'k8s-master',    'status': 'Ready',    'role': 'control-plane', 'version': 'v1.28.0', 'os': 'Ubuntu 22.04', 'cpu': '4', 'memory': '8Gi'},
    {'name': 'k8s-worker-01', 'status': 'Ready',    'role': 'worker',        'version': 'v1.28.0', 'os': 'Ubuntu 22.04', 'cpu': '8', 'memory': '16Gi'},
    {'name': 'k8s-worker-02', 'status': 'NotReady', 'role': 'worker',        'version': 'v1.28.0', 'os': 'Ubuntu 22.04', 'cpu': '8', 'memory': '16Gi'},
]

DEMO_K8S_PODS = [
    {'name': 'nginx-pod-abc12',       'namespace': 'default',     'status': 'Running',   'node': 'k8s-worker-01', 'image': 'nginx:1.25'},
    {'name': 'postgres-pod-def34',    'namespace': 'default',     'status': 'Running',   'node': 'k8s-worker-01', 'image': 'postgres:15'},
    {'name': 'coredns-pod-xyz78',     'namespace': 'kube-system', 'status': 'Running',   'node': 'k8s-master',    'image': 'coredns:1.10'},
    {'name': 'kube-proxy-pod-qrs56',  'namespace': 'kube-system', 'status': 'Running',   'node': 'k8s-worker-02', 'image': 'kube-proxy:v1.28.0'},
    {'name': 'broken-pod-aaa99',      'namespace': 'monitoring',  'status': 'CrashLoop', 'node': 'k8s-worker-01', 'image': 'prometheus:latest'},
]


def _call_k8s_api(api_url: str, token: str, path: str):
    """Appelle l'API Kubernetes via requests + Bearer token."""
    try:
        import requests
        headers = {'Authorization': f'Bearer {token}', 'Accept': 'application/json'}
        url = f'{api_url.rstrip("/")}{path}'
        resp = requests.get(url, headers=headers, verify=False, timeout=10)
        resp.raise_for_status()
        return resp.json()
    except Exception as e:
        raise RuntimeError(f'Erreur API K8s: {e}') from e


@bp.route('/<cluster_id>/kubernetes/clusters', methods=['GET'])
def list_k8s_clusters(cluster_id: str):
    try:
        clusters = db.load_k8s_clusters(cluster_id)
        return jsonify({'clusters': clusters})
    except Exception as e:
        logger.warning(f'[kubernetes] list_clusters: {e}')
        return jsonify({'clusters': DEMO_K8S_CLUSTERS})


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
    try:
        k8s = db.get_k8s_cluster(kid)
        if not k8s:
            return jsonify({'nodes': DEMO_K8S_NODES})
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
    except Exception as e:
        logger.warning(f'[kubernetes] nodes {kid}: {e}')
        return jsonify({'nodes': DEMO_K8S_NODES})


@bp.route('/<cluster_id>/kubernetes/clusters/<kid>/pods', methods=['GET'])
def k8s_pods(cluster_id: str, kid: str):
    try:
        k8s = db.get_k8s_cluster(kid)
        if not k8s:
            return jsonify({'pods': DEMO_K8S_PODS})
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
    except Exception as e:
        logger.warning(f'[kubernetes] pods {kid}: {e}')
        return jsonify({'pods': DEMO_K8S_PODS})


@bp.route('/<cluster_id>/kubernetes/clusters/<kid>', methods=['DELETE'])
def delete_k8s_cluster(cluster_id: str, kid: str):
    try:
        db.delete_k8s_cluster(kid)
        return jsonify({'status': 'deleted'})
    except Exception as e:
        logger.warning(f'[kubernetes] delete {kid}: {e}')
        return jsonify({'error': str(e)}), 500
