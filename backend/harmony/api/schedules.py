# -*- coding: utf-8 -*-
"""
Harmony — API Scheduler (planificateur d'actions VM).

GET    /api/schedules          — liste tous les schedules (?cluster_id= optionnel)
POST   /api/schedules          — créer un schedule
PUT    /api/schedules/<id>     — modifier un schedule
DELETE /api/schedules/<id>     — supprimer un schedule
PATCH  /api/schedules/<id>/toggle  — activer/désactiver
POST   /api/schedules/<id>/run     — exécution immédiate manuelle
"""

import logging
import uuid
from flask import Blueprint, jsonify, request
from harmony import db
from harmony.events import emitter
from harmony.proxmox import manager as mgr
from datetime import datetime, timezone

logger = logging.getLogger('harmony.api.schedules')
bp = Blueprint('schedules', __name__, url_prefix='/api/schedules')

VALID_ACTIONS = {'start', 'stop', 'shutdown', 'reboot', 'snapshot', 'backup'}
VALID_VM_TYPES = {'qemu', 'lxc'}


def _schedule_to_dict(s: dict) -> dict:
    """Normalise un schedule depuis la DB."""
    raw_days = s.get('days', '0,1,2,3,4,5,6')
    if isinstance(raw_days, str):
        try:
            days = [int(d.strip()) for d in raw_days.split(',') if d.strip()]
        except Exception:
            days = list(range(7))
    else:
        days = list(raw_days)
    return {**s, 'days': days, 'enabled': bool(s.get('enabled', True))}


@bp.route('/', methods=['GET'])
def list_schedules():
    cluster_id = request.args.get('cluster_id')
    schedules = db.load_schedules(cluster_id=cluster_id)
    return jsonify({'schedules': [_schedule_to_dict(s) for s in schedules]})


@bp.route('/', methods=['POST'])
def create_schedule():
    body = request.get_json(silent=True) or {}

    # Validation des champs obligatoires
    required = ('name', 'cluster_id', 'vmid', 'node', 'vm_type', 'action', 'hour')
    missing = [f for f in required if f not in body or body[f] is None]
    if missing:
        return jsonify({'error': f'Champs manquants : {missing}'}), 400

    if body.get('vm_type') not in VALID_VM_TYPES:
        return jsonify({'error': f'vm_type invalide. Valeurs: {VALID_VM_TYPES}'}), 400
    if body.get('action') not in VALID_ACTIONS:
        return jsonify({'error': f'action invalide. Valeurs: {VALID_ACTIONS}'}), 400

    days = body.get('days', list(range(7)))
    if isinstance(days, list):
        days_str = ','.join(str(d) for d in days)
    else:
        days_str = str(days)

    sid = str(uuid.uuid4())
    s = {
        'id': sid,
        'name': body['name'],
        'cluster_id': body['cluster_id'],
        'vmid': int(body['vmid']),
        'node': body['node'],
        'vm_type': body['vm_type'],
        'action': body['action'],
        'snap_name': body.get('snap_name'),
        'hour': int(body['hour']),
        'minute': int(body.get('minute', 0)),
        'days': days_str,
        'enabled': int(body.get('enabled', True)),
        'last_run': None,
    }
    db.save_schedule(s)
    logger.info(f'[schedules] Créé: {s["name"]} ({sid})')
    return jsonify({'schedule': _schedule_to_dict(db.get_schedule(sid))}), 201


@bp.route('/<sid>', methods=['PUT'])
def update_schedule(sid):
    existing = db.get_schedule(sid)
    if not existing:
        return jsonify({'error': 'Schedule non trouvé'}), 404

    body = request.get_json(silent=True) or {}

    if 'vm_type' in body and body['vm_type'] not in VALID_VM_TYPES:
        return jsonify({'error': f'vm_type invalide. Valeurs: {VALID_VM_TYPES}'}), 400
    if 'action' in body and body['action'] not in VALID_ACTIONS:
        return jsonify({'error': f'action invalide. Valeurs: {VALID_ACTIONS}'}), 400

    # Fusionner les modifications
    updated = {**existing}
    for field in ('name', 'cluster_id', 'vmid', 'node', 'vm_type', 'action',
                  'snap_name', 'hour', 'minute', 'enabled'):
        if field in body:
            updated[field] = body[field]

    if 'days' in body:
        days = body['days']
        if isinstance(days, list):
            updated['days'] = ','.join(str(d) for d in days)
        else:
            updated['days'] = str(days)

    if 'vmid' in updated:
        updated['vmid'] = int(updated['vmid'])
    if 'hour' in updated:
        updated['hour'] = int(updated['hour'])
    if 'minute' in updated:
        updated['minute'] = int(updated['minute'])
    if 'enabled' in updated:
        updated['enabled'] = int(bool(updated['enabled']))

    db.save_schedule(updated)
    return jsonify({'schedule': _schedule_to_dict(db.get_schedule(sid))})


@bp.route('/<sid>', methods=['DELETE'])
def delete_schedule(sid):
    if not db.get_schedule(sid):
        return jsonify({'error': 'Schedule non trouvé'}), 404
    db.delete_schedule(sid)
    logger.info(f'[schedules] Supprimé: {sid}')
    return jsonify({'status': 'deleted'})


@bp.route('/<sid>/toggle', methods=['POST', 'PATCH'])
def toggle_schedule(sid):
    s = db.get_schedule(sid)
    if not s:
        return jsonify({'error': 'Schedule non trouvé'}), 404
    s['enabled'] = 0 if s.get('enabled') else 1
    db.save_schedule(s)
    return jsonify({'schedule': _schedule_to_dict(db.get_schedule(sid))})


@bp.route('/<sid>/run', methods=['POST'])
def run_schedule_now(sid):
    s = db.get_schedule(sid)
    if not s:
        return jsonify({'error': 'Schedule non trouvé'}), 404

    client = mgr.get(s['cluster_id'])
    if not client:
        return jsonify({'error': f'Cluster {s["cluster_id"]} non connecté'}), 503

    now = datetime.now(timezone.utc)
    try:
        if s['action'] == 'snapshot':
            snap = s.get('snap_name') or f'sched-{now.strftime("%Y%m%d-%H%M")}'
            result = client.vm_snapshot_create(
                s['node'], s['vm_type'], s['vmid'],
                snapname=snap,
                description='Snapshot planifié Harmony (exécution manuelle)'
            )
        else:
            result = client.vm_action(s['node'], s['vm_type'], s['vmid'], s['action'])
        db.update_schedule_last_run(sid, now.isoformat())
        logger.info(f'[schedules] Exécution manuelle: {s["name"]} — {s["action"]} #{s["vmid"]} OK')
        emitter.emit_vm(s['action'], s['cluster_id'], s['node'], s['vm_type'], s['vmid'])
        return jsonify({'status': 'ok', 'result': result or ''})
    except Exception as e:
        logger.warning(f'[schedules] Exécution manuelle échouée: {s["name"]}: {e}')
        return jsonify({'error': str(e)}), 500
