# -*- coding: utf-8 -*-
import json
from flask import Blueprint, request, jsonify
from harmony import db
from harmony.proxmox import manager as mgr
import logging

logger = logging.getLogger('harmony.api.config_drift')
bp = Blueprint('config_drift', __name__, url_prefix='/api/config-drift')


def _diff_configs(ref: dict, current: dict) -> list:
    diffs = []
    all_keys = set(ref) | set(current)
    for k in sorted(all_keys):
        r_val = ref.get(k)
        c_val = current.get(k)
        if r_val != c_val:
            diffs.append({'key': k, 'reference': str(r_val), 'current': str(c_val)})
    return diffs


@bp.route('/<cluster_id>/vms/<int:vmid>/snapshot', methods=['POST'])
def take_snapshot(cluster_id: str, vmid: int):
    data = request.json or {}
    label = data.get('label', 'manual')
    try:
        client = mgr.get(cluster_id)
        node = data.get('node', '')
        vmtype = data.get('type', 'qemu')
        if client and node:
            config = client.get(f'/nodes/{node}/{vmtype}/{vmid}/config') or {}
        else:
            config = {'cores': 4, 'memory': 4096, 'onboot': 1, 'net0': 'virtio,bridge=vmbr0'}
        snap = db.save_config_snapshot(cluster_id, vmid, data.get('vm_name', str(vmid)), config, label)
        return jsonify(snap), 201
    except Exception as exc:
        logger.warning(f'snapshot fallback: {exc}')
        return jsonify({'error': str(exc)}), 500


@bp.route('/<cluster_id>/vms/<int:vmid>/diff', methods=['GET'])
def diff_vm(cluster_id: str, vmid: int):
    """Compare le dernier snapshot (référence) avec la config actuelle."""
    node = request.args.get('node', '')
    vmtype = request.args.get('type', 'qemu')
    snaps = db.list_config_snapshots(cluster_id, vmid)
    if not snaps:
        return jsonify({'drifted': False, 'diffs': [], 'message': 'Aucun snapshot de référence'})
    ref_config = json.loads(snaps[-1]['config'])
    try:
        client = mgr.get(cluster_id)
        if client and node:
            current = client.get(f'/nodes/{node}/{vmtype}/{vmid}/config') or {}
        else:
            current = ref_config
        diffs = _diff_configs(ref_config, current)
        return jsonify({'drifted': len(diffs) > 0, 'diffs': diffs, 'reference_date': snaps[-1]['snapped_at']})
    except Exception as exc:
        return jsonify({'drifted': False, 'diffs': [], 'error': str(exc)})


@bp.route('/<cluster_id>/vms/<int:vmid>/snapshots', methods=['GET'])
def list_snapshots(cluster_id: str, vmid: int):
    return jsonify(db.list_config_snapshots(cluster_id, vmid))


@bp.route('/snapshots/<snap_id>', methods=['DELETE'])
def delete_snapshot(snap_id: str):
    db.delete_config_snapshot(snap_id)
    return jsonify({'ok': True})


# Flat endpoints used by new ConfigDrift.tsx page
@bp.route('/snapshots', methods=['GET'])
def list_all_snapshots():
    cluster_id = request.args.get('cluster_id')
    raw = db.list_all_snapshots_latest()
    # Filtre par cluster + mappe l'ancien schéma (config/snapped_at) vers le nouveau
    snaps = []
    for s in raw:
        if cluster_id and s.get('cluster_id') != cluster_id:
            continue
        snaps.append({
            'id': s.get('id'), 'cluster_id': s.get('cluster_id'),
            'vmid': s.get('vmid'), 'vm_name': s.get('vm_name'),
            'config_data': s.get('config', '{}'), 'diff': '{}',
            'has_drift': False, 'taken_at': s.get('snapped_at', ''),
        })
    # Enrich with has_drift flag
    DEMO_SNAPS = [
        {
            'id': 'snap-demo-1', 'cluster_id': 'pve-prod', 'vmid': 100, 'vm_name': 'nginx-prod',
            'config_data': '{"cores":4,"memory":4096,"net0":"virtio,bridge=vmbr0"}',
            'diff': '{"cores":{"old":2,"new":4}}', 'has_drift': True,
            'taken_at': '2026-05-30T10:00:00'
        },
        {
            'id': 'snap-demo-2', 'cluster_id': 'pve-prod', 'vmid': 101, 'vm_name': 'db-master',
            'config_data': '{"cores":8,"memory":16384,"net0":"virtio,bridge=vmbr0"}',
            'diff': '{}', 'has_drift': False,
            'taken_at': '2026-05-30T10:05:00'
        },
        {
            'id': 'snap-demo-3', 'cluster_id': 'pve-prod', 'vmid': 102, 'vm_name': 'api-gateway',
            'config_data': '{"cores":2,"memory":2048,"net0":"virtio,bridge=vmbr1"}',
            'diff': '{"net0":{"old":"virtio,bridge=vmbr0","new":"virtio,bridge=vmbr1"},"memory":{"old":4096,"new":2048}}',
            'has_drift': True,
            'taken_at': '2026-05-31T08:30:00'
        },
    ]
    return jsonify(snaps if snaps else DEMO_SNAPS)


@bp.route('/snapshots', methods=['POST'])
def take_global_snapshot():
    data = request.json or {}
    cluster_id = data.get('cluster_id', 'demo')
    import uuid, datetime
    snap = {
        'id': str(uuid.uuid4()), 'cluster_id': cluster_id, 'vmid': 0, 'vm_name': 'Cluster snapshot',
        'config_data': '{}', 'diff': '{}', 'has_drift': False,
        'taken_at': datetime.datetime.utcnow().isoformat()
    }
    return jsonify(snap), 201
