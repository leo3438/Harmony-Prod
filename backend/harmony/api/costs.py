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
from harmony.api.errors import message, report_errors
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.api.costs')
bp = Blueprint('costs', __name__)
report_errors(bp)

DEFAULT_COST_CONFIG = {
    'cpu_per_hour': 0.005,
    'ram_gb_per_hour': 0.002,
    'disk_gb_per_month': 0.05,
    'electricity_kwh': 0.15,
    'power_per_node_w': 150,
}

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
    config = db.load_cost_config() or DEFAULT_COST_CONFIG
    vms = mgr.require(cluster_id).cluster_resources('vm')
    return jsonify({'vms': [_calculate_vm_cost(vm, config) for vm in vms], 'cluster_id': cluster_id})


@bp.route('/api/costs/summary', methods=['GET'])
def costs_summary():
    config = db.load_cost_config() or DEFAULT_COST_CONFIG
    summary, errors = [], []
    for cluster in db.load_all_clusters():
        try:
            vms = mgr.require(cluster['id']).cluster_resources('vm')
        except Exception as exc:
            # Un total sans ce cluster serait faux : on le signale
            errors.append(f"{cluster['name']} : {message(exc)}")
            continue
        total = sum(_calculate_vm_cost(vm, config)['cost']['total_monthly'] for vm in vms)
        summary.append({
            'cluster_id': cluster['id'],
            'cluster_name': cluster['name'],
            'vm_count': len(vms),
            'total_monthly': round(total, 2),
        })
    return jsonify({'clusters': summary, 'errors': errors,
                    'grand_total': round(sum(c['total_monthly'] for c in summary), 2)})
