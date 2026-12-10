# -*- coding: utf-8 -*-
"""
Harmony — API rapports / exports CSV ou JSON.

GET /api/clusters/<cid>/reports/vms?format=csv|json&node=<node>
      Liste toutes les VMs du cluster (filtrage optionnel par node).
      Champs: vmid, name, type, status, node, cpu, maxcpu, mem, maxmem, uptime

GET /api/clusters/<cid>/reports/nodes?format=csv|json
      Liste tous les nœuds du cluster.
      Champs: node, status, cpu, maxcpu, mem, maxmem, disk, maxdisk

GET /api/reports/global?format=csv|json
      Combine toutes les VMs de tous les clusters.
      Ajoute colonnes: cluster_id, cluster_name
"""

import csv
import io
import logging
from flask import Blueprint, jsonify, request, Response
from harmony.proxmox import manager as mgr
from harmony.plugins.guard import require_plugin

logger = logging.getLogger('harmony.api.reports')
bp = Blueprint('reports', __name__, url_prefix='/api/clusters')
PLUGIN_ID = 'plugin-reports'

# Blueprint séparé pour la route globale (pas de prefix /api/clusters)
global_bp = Blueprint('reports_global', __name__, url_prefix='/api')

VM_FIELDS   = ['vmid', 'name', 'type', 'status', 'node', 'cpu', 'maxcpu', 'mem', 'maxmem', 'uptime']
NODE_FIELDS = ['node', 'status', 'cpu', 'maxcpu', 'mem', 'maxmem', 'disk', 'maxdisk']


def _csv_response(rows: list, fields: list, filename: str) -> Response:
    output = io.StringIO()
    writer = csv.DictWriter(output, fieldnames=fields, extrasaction='ignore')
    writer.writeheader()
    writer.writerows(rows)
    return Response(
        output.getvalue(),
        mimetype='text/csv',
        headers={'Content-Disposition': f'attachment; filename={filename}'},
    )


def _extract_vm_row(r: dict) -> dict:
    return {
        'vmid':   r.get('vmid', ''),
        'name':   r.get('name', ''),
        'type':   r.get('type', ''),
        'status': r.get('status', ''),
        'node':   r.get('node', ''),
        'cpu':    r.get('cpu', 0),
        'maxcpu': r.get('maxcpu', 0),
        'mem':    r.get('mem', 0),
        'maxmem': r.get('maxmem', 0),
        'uptime': r.get('uptime', 0),
    }


def _extract_node_row(r: dict) -> dict:
    return {
        'node':    r.get('node', ''),
        'status':  r.get('status', ''),
        'cpu':     r.get('cpu', 0),
        'maxcpu':  r.get('maxcpu', 0),
        'mem':     r.get('mem', 0),
        'maxmem':  r.get('maxmem', 0),
        'disk':    r.get('disk', 0),
        'maxdisk': r.get('maxdisk', 0),
    }


# ── Rapport VMs d'un cluster ──────────────────────────────────────────────────

@bp.route('/<cid>/reports/vms', methods=['GET'])
@require_plugin(PLUGIN_ID)
def report_vms(cid):
    client = mgr.get(cid)
    if not client:
        return jsonify({'error': 'Cluster introuvable'}), 404

    fmt  = request.args.get('format', 'json').lower()
    node = request.args.get('node', '').strip()

    try:
        resources = client.cluster_resources()
        rows = []
        for r in resources:
            if r.get('type') not in ('qemu', 'lxc'):
                continue
            if node and r.get('node', '') != node:
                continue
            rows.append(_extract_vm_row(r))

        if fmt == 'csv':
            return _csv_response(rows, VM_FIELDS, 'vms.csv')
        return jsonify({'vms': rows, 'count': len(rows)})
    except Exception as e:
        logger.warning(f'report_vms {cid}: {e}')
        return jsonify({'error': str(e)}), 500


# ── Rapport nœuds d'un cluster ────────────────────────────────────────────────

@bp.route('/<cid>/reports/nodes', methods=['GET'])
@require_plugin(PLUGIN_ID)
def report_nodes(cid):
    client = mgr.get(cid)
    if not client:
        return jsonify({'error': 'Cluster introuvable'}), 404

    fmt = request.args.get('format', 'json').lower()

    try:
        nodes_data = client.nodes()
        rows = [_extract_node_row(n) for n in nodes_data]

        if fmt == 'csv':
            return _csv_response(rows, NODE_FIELDS, 'nodes.csv')
        return jsonify({'nodes': rows, 'count': len(rows)})
    except Exception as e:
        logger.warning(f'report_nodes {cid}: {e}')
        return jsonify({'error': str(e)}), 500


# ── Rapport global (tous les clusters) ───────────────────────────────────────

GLOBAL_VM_FIELDS = ['cluster_id', 'cluster_name'] + VM_FIELDS


@global_bp.route('/reports/global', methods=['GET'])
@require_plugin(PLUGIN_ID)
def report_global():
    fmt = request.args.get('format', 'json').lower()

    all_clients = mgr.all_clients()
    rows = []

    for cluster_id, client in all_clients.items():
        cluster_name = getattr(client, 'name', cluster_id)
        try:
            resources = client.cluster_resources()
            for r in resources:
                if r.get('type') not in ('qemu', 'lxc'):
                    continue
                row = _extract_vm_row(r)
                row['cluster_id']   = cluster_id
                row['cluster_name'] = cluster_name
                rows.append(row)
        except Exception as e:
            logger.warning(f'report_global cluster {cluster_id}: {e}')

    if fmt == 'csv':
        return _csv_response(rows, GLOBAL_VM_FIELDS, 'global_vms.csv')
    return jsonify({'vms': rows, 'count': len(rows)})
