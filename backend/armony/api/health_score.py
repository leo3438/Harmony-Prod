# -*- coding: utf-8 -*-
"""
ArmonyProx — Health Score API.

GET /api/clusters/<cid>/health
    → Score de santé de tous les nœuds et VMs du cluster.
    → Retourne {nodes: [...], vms: [...], cluster_score: int}

GET /api/clusters/<cid>/nodes/<node>/health-score
    → Score d'un nœud spécifique.
"""

import logging
from flask import Blueprint, jsonify
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.health_score')
bp = Blueprint('health_score', __name__, url_prefix='/api/clusters')


# ── Algorithme de score ───────────────────────────────────────────────────────

def calculate_vm_score(vm: dict) -> tuple:
    """
    Score 0-100 pour une VM.
    Retourne (score: int, factors: list[dict])
    """
    score = 100
    factors = []

    status = vm.get('status', 'unknown')
    cpu = vm.get('cpu', 0) or 0
    mem = vm.get('mem', 0) or 0
    maxmem = vm.get('maxmem', 1) or 1
    disk = vm.get('disk', 0) or 0
    maxdisk = vm.get('maxdisk', 1) or 1
    uptime = vm.get('uptime', 0) or 0

    if status != 'running':
        score -= 30
        factors.append({'key': 'stopped', 'label': 'VM arrêtée', 'impact': -30})
    else:
        if cpu > 0.95:
            score -= 35
            factors.append({'key': 'cpu_critical', 'label': 'CPU critique (>95%)', 'impact': -35, 'value': f'{cpu*100:.0f}%'})
        elif cpu > 0.85:
            score -= 20
            factors.append({'key': 'cpu_high', 'label': 'CPU élevé (>85%)', 'impact': -20, 'value': f'{cpu*100:.0f}%'})

        mem_ratio = mem / maxmem if maxmem else 0
        if mem_ratio > 0.90:
            score -= 20
            factors.append({'key': 'memory_high', 'label': 'Mémoire haute (>90%)', 'impact': -20, 'value': f'{mem_ratio*100:.0f}%'})

        disk_ratio = disk / maxdisk if maxdisk else 0
        if disk_ratio > 0.95:
            score -= 25
            factors.append({'key': 'disk_critical', 'label': 'Disque critique (>95%)', 'impact': -25, 'value': f'{disk_ratio*100:.0f}%'})

        if 0 < uptime < 3600:
            score -= 10
            factors.append({'key': 'recently_restarted', 'label': 'Redémarré récemment (<1h)', 'impact': -10})

    return max(0, score), factors


def calculate_node_score(node: dict) -> tuple:
    """Score 0-100 pour un nœud."""
    score = 100
    factors = []

    status = node.get('status', 'unknown')
    cpu = node.get('cpu', 0) or 0
    mem = node.get('mem', 0) or 0
    maxmem = node.get('maxmem', 1) or 1

    if status != 'online':
        score -= 50
        factors.append({'key': 'offline', 'label': 'Nœud hors ligne', 'impact': -50})
        return max(0, score), factors

    if cpu > 0.95:
        score -= 35
        factors.append({'key': 'cpu_critical', 'label': 'CPU critique (>95%)', 'impact': -35, 'value': f'{cpu*100:.0f}%'})
    elif cpu > 0.85:
        score -= 20
        factors.append({'key': 'cpu_high', 'label': 'CPU élevé (>85%)', 'impact': -20, 'value': f'{cpu*100:.0f}%'})

    mem_ratio = mem / maxmem if maxmem else 0
    if mem_ratio > 0.90:
        score -= 20
        factors.append({'key': 'memory_high', 'label': 'Mémoire haute (>90%)', 'impact': -20, 'value': f'{mem_ratio*100:.0f}%'})

    return max(0, score), factors


# ── Fallback démo ─────────────────────────────────────────────────────────────

def _demo_health():
    nodes = [
        {'node': 'pve01', 'score': 95, 'factors': []},
        {'node': 'pve02', 'score': 72, 'factors': [{'key': 'cpu_high', 'label': 'CPU élevé', 'impact': -20, 'value': '88%'}]},
        {'node': 'pve03', 'score': 88, 'factors': []},
    ]
    vms = [
        {'vmid': 100, 'name': 'nginx-prod',    'score': 98, 'factors': []},
        {'vmid': 101, 'name': 'postgres-db',   'score': 75, 'factors': [{'key': 'memory_high', 'label': 'Mémoire haute', 'impact': -20, 'value': '91%'}]},
        {'vmid': 102, 'name': 'k8s-master',    'score': 92, 'factors': []},
        {'vmid': 103, 'name': 'k8s-worker-01', 'score': 58, 'factors': [{'key': 'cpu_high', 'label': 'CPU élevé', 'impact': -20, 'value': '87%'}, {'key': 'memory_high', 'label': 'Mémoire haute', 'impact': -20, 'value': '93%'}]},
        {'vmid': 200, 'name': 'nginx-ct',      'score': 99, 'factors': []},
        {'vmid': 201, 'name': 'backup-agent',  'score': 70, 'factors': [{'key': 'stopped', 'label': 'VM arrêtée', 'impact': -30}]},
    ]
    all_scores = [n['score'] for n in nodes] + [v['score'] for v in vms]
    cluster_score = int(sum(all_scores) / len(all_scores)) if all_scores else 0
    return {'nodes': nodes, 'vms': vms, 'cluster_score': cluster_score}


# ── Routes ─────────────────────────────────────────────────────────────────────

@bp.route('/<cid>/health', methods=['GET'])
def cluster_health(cid: str):
    """Score de santé pour tous les nœuds et VMs du cluster."""
    try:
        client = mgr.get(cid)
        if not client:
            return jsonify(_demo_health())

        raw_nodes = client.get('/nodes') or []
        node_results = []
        for n in raw_nodes:
            s, f = calculate_node_score(n)
            node_results.append({'node': n.get('node', ''), 'score': s, 'factors': f})

        vm_results = []
        for n in raw_nodes:
            node_name = n.get('node', '')
            try:
                vms = client.get(f'/nodes/{node_name}/qemu') or []
                for vm in vms:
                    s, f = calculate_vm_score(vm)
                    vm_results.append({'vmid': vm.get('vmid'), 'name': vm.get('name', str(vm.get('vmid', ''))), 'score': s, 'factors': f})
            except Exception:
                pass
            try:
                lxcs = client.get(f'/nodes/{node_name}/lxc') or []
                for lxc in lxcs:
                    s, f = calculate_vm_score(lxc)
                    vm_results.append({'vmid': lxc.get('vmid'), 'name': lxc.get('name', str(lxc.get('vmid', ''))), 'score': s, 'factors': f})
            except Exception:
                pass

        all_scores = [n['score'] for n in node_results] + [v['score'] for v in vm_results]
        cluster_score = int(sum(all_scores) / len(all_scores)) if all_scores else 0

        return jsonify({'nodes': node_results, 'vms': vm_results, 'cluster_score': cluster_score})

    except Exception as exc:
        logger.warning(f'[health_score] Fallback démo: {exc}')
        return jsonify(_demo_health())


@bp.route('/<cid>/nodes/<node>/health-score', methods=['GET'])
def node_health_score(cid: str, node: str):
    """Score de santé d'un nœud spécifique."""
    try:
        client = mgr.get(cid)
        if not client:
            return jsonify({'node': node, 'score': 85, 'factors': []})

        raw_nodes = client.get('/nodes') or []
        node_data = next((n for n in raw_nodes if n.get('node') == node), {})
        s, f = calculate_node_score(node_data)
        return jsonify({'node': node, 'score': s, 'factors': f})

    except Exception as exc:
        logger.warning(f'[health_score] node fallback: {exc}')
        return jsonify({'node': node, 'score': 85, 'factors': []})
