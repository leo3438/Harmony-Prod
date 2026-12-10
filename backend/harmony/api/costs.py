# -*- coding: utf-8 -*-
"""
Harmony — API Estimation des coûts.

GET  /api/costs/config
POST /api/costs/config
GET  /api/clusters/<cid>/costs
GET  /api/costs/summary
"""

import logging
from flask import Blueprint, jsonify, request
from harmony import db
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.api.costs')
bp = Blueprint('costs', __name__)

DEFAULT_COST_CONFIG = {
    'cpu_per_hour': 0.005,
    'ram_gb_per_hour': 0.002,
    'disk_gb_per_month': 0.05,
    'electricity_kwh': 0.15,
    'power_per_node_w': 150,
}

DEMO_VMS = [
    {'vmid': 100, 'name': 'nginx-prod',    'node': 'pve01', 'cores': 2,  'maxmem': 2e9,   'maxdisk': 50e9,  'status': 'running'},
    {'vmid': 101, 'name': 'postgres-db',   'node': 'pve01', 'cores': 4,  'maxmem': 8e9,   'maxdisk': 200e9, 'status': 'running'},
    {'vmid': 102, 'name': 'k8s-master',    'node': 'pve02', 'cores': 4,  'maxmem': 8e9,   'maxdisk': 100e9, 'status': 'running'},
    {'vmid': 103, 'name': 'k8s-worker-01', 'node': 'pve02', 'cores': 8,  'maxmem': 16e9,  'maxdisk': 200e9, 'status': 'running'},
    {'vmid': 200, 'name': 'nginx-ct',      'node': 'pve01', 'cores': 1,  'maxmem': 0.5e9, 'maxdisk': 20e9,  'status': 'running'},
]


def _calculate_vm_cost(vm: dict, config: dict) -> dict:
    cores = vm.get('cores', vm.get('maxcpu', 1))
    ram_gb = vm.get('maxmem', 0) / (1024 ** 3)
    disk_gb = vm.get('maxdisk', 0) / (1024 ** 3)

    cpu_monthly = cores * config.get('cpu_per_hour', 0.005) * 24 * 30
    ram_monthly = ram_gb * config.get('ram_gb_per_hour', 0.002) * 24 * 30
    disk_monthly = disk_gb * config.get('disk_gb_per_month', 0.05)
    total = cpu_monthly + ram_monthly + disk_monthly

    return {
        **vm,
        'cost': {
            'cpu_monthly': round(cpu_monthly, 2),
            'ram_monthly': round(ram_monthly, 2),
            'disk_monthly': round(disk_monthly, 2),
            'total_monthly': round(total, 2),
        },
    }


@bp.route('/api/costs/config', methods=['GET'])
def get_cost_config():
    try:
        config = db.load_cost_config()
        return jsonify(config or DEFAULT_COST_CONFIG)
    except Exception as e:
        logger.warning(f'[costs] get_config: {e}')
        return jsonify(DEFAULT_COST_CONFIG)


@bp.route('/api/costs/config', methods=['POST'])
def save_cost_config():
    body = request.get_json(silent=True) or {}
    try:
        db.save_cost_config(body)
        return jsonify({'status': 'ok', **body})
    except Exception as e:
        logger.warning(f'[costs] save_config: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/api/clusters/<cluster_id>/costs', methods=['GET'])
def cluster_costs(cluster_id: str):
    try:
        config = db.load_cost_config() or DEFAULT_COST_CONFIG
    except Exception:
        config = DEFAULT_COST_CONFIG

    client = mgr.get(cluster_id)
    if not client:
        vms_with_costs = [_calculate_vm_cost(vm, config) for vm in DEMO_VMS]
        return jsonify({'vms': vms_with_costs, 'cluster_id': cluster_id, 'demo': True})

    try:
        vms = client.get_vms()
        vms_with_costs = [_calculate_vm_cost(vm, config) for vm in vms]
        return jsonify({'vms': vms_with_costs, 'cluster_id': cluster_id, 'demo': False})
    except Exception as e:
        logger.warning(f'[costs] cluster_costs {cluster_id}: {e}')
        vms_with_costs = [_calculate_vm_cost(vm, config) for vm in DEMO_VMS]
        return jsonify({'vms': vms_with_costs, 'cluster_id': cluster_id, 'demo': True})


@bp.route('/api/costs/summary', methods=['GET'])
def costs_summary():
    try:
        config = db.load_cost_config() or DEFAULT_COST_CONFIG
    except Exception:
        config = DEFAULT_COST_CONFIG

    clusters = db.load_all_clusters()
    summary = []
    grand_total = 0.0

    for cluster in clusters:
        cid = cluster['id']
        client = mgr.get(cid)
        vms = []
        try:
            if client:
                vms = client.get_vms()
        except Exception:
            pass
        if not vms:
            vms = DEMO_VMS

        cluster_total = sum(
            _calculate_vm_cost(vm, config)['cost']['total_monthly']
            for vm in vms
        )
        summary.append({
            'cluster_id': cid,
            'cluster_name': cluster['name'],
            'vm_count': len(vms),
            'total_monthly': round(cluster_total, 2),
        })
        grand_total += cluster_total

    if not summary:
        # Demo
        demo_total = sum(_calculate_vm_cost(vm, config)['cost']['total_monthly'] for vm in DEMO_VMS)
        summary = [{'cluster_id': 'demo', 'cluster_name': 'Demo Cluster', 'vm_count': len(DEMO_VMS), 'total_monthly': round(demo_total, 2)}]
        grand_total = demo_total

    return jsonify({'clusters': summary, 'grand_total': round(grand_total, 2)})
