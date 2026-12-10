# -*- coding: utf-8 -*-
import json
from flask import Blueprint, request, jsonify
from harmony import db
from harmony.api.errors import message, report_errors
from harmony.proxmox import manager as mgr
import logging

logger = logging.getLogger('harmony.api.config_drift')
bp = Blueprint('config_drift', __name__, url_prefix='/api/config-drift')
report_errors(bp)


def _diff_configs(ref: dict, current: dict) -> list:
    diffs = []
    # « digest » est une empreinte : il change dès qu'un autre réglage change
    all_keys = (set(ref) | set(current)) - {'digest'}
    for k in sorted(all_keys):
        r_val = ref.get(k)
        c_val = current.get(k)
        if r_val != c_val:
            diffs.append({'key': k, 'reference': str(r_val), 'current': str(c_val)})
    return diffs


@bp.route('/<cluster_id>/vms/<int:vmid>/snapshots', methods=['GET'])
def list_snapshots(cluster_id: str, vmid: int):
    return jsonify(db.list_config_snapshots(cluster_id, vmid))


@bp.route('/snapshots/<snap_id>', methods=['DELETE'])
def delete_snapshot(snap_id: str):
    db.delete_config_snapshot(snap_id)
    return jsonify({'ok': True})


# Flat endpoints used by new ConfigDrift.tsx page


def _config(client, vm: dict) -> dict:
    return client.get(f"/nodes/{vm['node']}/{vm['type']}/{vm['vmid']}/config") or {}


def _find_vm(client, vmid: int) -> dict:
    for vm in client.vms():
        if vm['vmid'] == vmid:
            return vm
    raise RuntimeError(f'VM {vmid} introuvable')


@bp.route('/<cluster_id>/vms/<int:vmid>/snapshot', methods=['POST'])
def take_snapshot(cluster_id: str, vmid: int):
    data = request.get_json(silent=True) or {}
    client = mgr.require(cluster_id)
    vm = _find_vm(client, vmid)
    return jsonify(db.save_config_snapshot(
        cluster_id, vmid, vm['name'], _config(client, vm), data.get('label', 'manual'))), 201


@bp.route('/<cluster_id>/vms/<int:vmid>/diff', methods=['GET'])
def diff_vm(cluster_id: str, vmid: int):
    """Compare le premier relevé (référence) avec la config actuelle."""
    snaps = db.list_config_snapshots(cluster_id, vmid)
    if not snaps:
        return jsonify({'drifted': False, 'diffs': [], 'message': 'Aucun snapshot de référence'})
    client = mgr.require(cluster_id)
    diffs = _diff_configs(json.loads(snaps[-1]['config']), _config(client, _find_vm(client, vmid)))
    return jsonify({'drifted': bool(diffs), 'diffs': diffs, 'reference_date': snaps[-1]['snapped_at']})


@bp.route('/snapshots', methods=['GET'])
def list_all_snapshots():
    """Dernier relevé de chaque VM, comparé à son premier (la référence)."""
    cluster_id = request.args.get('cluster_id')
    result = []
    for s in db.list_all_snapshots_latest():
        if cluster_id and s['cluster_id'] != cluster_id:
            continue
        reference = db.list_config_snapshots(s['cluster_id'], s['vmid'])[-1]
        diffs = _diff_configs(json.loads(reference['config']), json.loads(s['config']))
        result.append({
            'id': s['id'], 'cluster_id': s['cluster_id'],
            'vmid': s['vmid'], 'vm_name': s['vm_name'],
            'config_data': s['config'],
            'diff': json.dumps({d['key']: {'old': d['reference'], 'new': d['current']} for d in diffs}),
            'has_drift': bool(diffs), 'taken_at': s['snapped_at'],
        })
    return jsonify(result)


@bp.route('/snapshots', methods=['POST'])
def take_global_snapshot():
    """Relève la configuration de toutes les VM du cluster."""
    cluster_id = (request.get_json(silent=True) or {}).get('cluster_id') or ''
    client = mgr.require(cluster_id)
    saved, errors = 0, []
    for vm in client.vms():
        try:
            db.save_config_snapshot(cluster_id, vm['vmid'], vm['name'], _config(client, vm), 'manual')
            saved += 1
        except Exception as exc:
            errors.append(f"{vm['name']} : {message(exc)}")
    if errors and not saved:
        raise RuntimeError(' ; '.join(errors))
    return jsonify({'saved': saved, 'errors': errors}), 201
