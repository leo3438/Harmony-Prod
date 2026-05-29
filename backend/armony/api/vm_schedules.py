# -*- coding: utf-8 -*-
"""
ArmonyProx — API Actions planifiées par VM (cron).

GET    /api/vm-schedules         → tous les schedules (filtrable par cluster/vmid)
POST   /api/vm-schedules         → créer
DELETE /api/vm-schedules/<id>    → supprimer
PATCH  /api/vm-schedules/<id>    → toggle enabled
"""

import logging
import uuid
from datetime import datetime, timezone
from flask import Blueprint, jsonify, request
from armony import db

logger = logging.getLogger('armony.api.vm_schedules')
bp = Blueprint('vm_schedules', __name__, url_prefix='/api/vm-schedules')

VALID_ACTIONS = {'start', 'stop', 'shutdown', 'reboot', 'snapshot'}
VALID_VM_TYPES = {'qemu', 'lxc'}


@bp.route('/', methods=['GET'])
def list_vm_schedules():
    cluster_id = request.args.get('cluster_id')
    vmid = request.args.get('vmid')
    try:
        schedules = db.load_vm_schedules(cluster_id=cluster_id, vmid=int(vmid) if vmid else None)
        return jsonify({'schedules': schedules})
    except Exception as e:
        logger.warning(f'[vm_schedules] list: {e}')
        return jsonify({'schedules': []})


@bp.route('/', methods=['POST'])
def create_vm_schedule():
    body = request.get_json(silent=True) or {}
    required = ('cluster_id', 'node', 'vmtype', 'vmid', 'action', 'cron_expr')
    missing = [f for f in required if not body.get(f)]
    if missing:
        return jsonify({'error': f'Champs manquants: {missing}'}), 400

    if body.get('vmtype') not in VALID_VM_TYPES:
        return jsonify({'error': f'vmtype invalide. Valeurs: {VALID_VM_TYPES}'}), 400
    if body.get('action') not in VALID_ACTIONS:
        return jsonify({'error': f'action invalide. Valeurs: {VALID_ACTIONS}'}), 400

    sid = str(uuid.uuid4())
    sched = {
        'id': sid,
        'cluster_id': body['cluster_id'],
        'node': body['node'],
        'vmtype': body['vmtype'],
        'vmid': int(body['vmid']),
        'action': body['action'],
        'cron_expr': body['cron_expr'],
        'enabled': int(body.get('enabled', True)),
        'last_run': None,
        'created_at': datetime.now(timezone.utc).isoformat(),
    }
    try:
        db.save_vm_schedule(sched)
        return jsonify({'status': 'ok', **sched}), 201
    except Exception as e:
        logger.warning(f'[vm_schedules] create: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<sid>', methods=['DELETE'])
def delete_vm_schedule(sid: str):
    try:
        db.delete_vm_schedule(sid)
        return jsonify({'status': 'deleted'})
    except Exception as e:
        logger.warning(f'[vm_schedules] delete {sid}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<sid>', methods=['PATCH'])
def toggle_vm_schedule(sid: str):
    try:
        schedules = db.load_vm_schedules()
        sched = next((s for s in schedules if s['id'] == sid), None)
        if not sched:
            return jsonify({'error': 'Schedule non trouvé'}), 404
        sched['enabled'] = 0 if sched.get('enabled') else 1
        db.save_vm_schedule(sched)
        return jsonify({'status': 'ok', **sched})
    except Exception as e:
        logger.warning(f'[vm_schedules] toggle {sid}: {e}')
        return jsonify({'error': str(e)}), 500
