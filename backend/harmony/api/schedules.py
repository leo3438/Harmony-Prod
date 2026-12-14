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
import re
import uuid
from flask import Blueprint, jsonify, request
from harmony import db, freeze
from harmony.api.errors import report_errors
from harmony.scheduler import tasks

logger = logging.getLogger('harmony.api.schedules')
bp = Blueprint('schedules', __name__, url_prefix='/api/schedules')
report_errors(bp)

VALID_ACTIONS = {'start', 'stop', 'shutdown', 'reboot', 'snapshot', 'backup'}
VALID_VM_TYPES = {'qemu', 'lxc'}


SNAP_PREFIX = re.compile(r'[A-Za-z][A-Za-z0-9_-]{0,23}')  # laisse la place de la date (40 en tout)


def _mistake(s: dict):
    """Ce qui empêcherait la tâche de marcher, ou None."""
    if s['vm_type'] not in VALID_VM_TYPES:
        return 'Type de VM invalide'
    if s['action'] not in VALID_ACTIONS:
        return 'Action invalide'
    if not 0 <= s['hour'] <= 23 or not 0 <= s['minute'] <= 59:
        return 'Heure invalide'
    if not re.fullmatch(r'[0-6](,[0-6])*', s['days']):
        return 'Choisir au moins un jour'
    if s['action'] == 'backup' and not s.get('storage'):
        return 'Choisir le stockage de la sauvegarde'
    if s['action'] == 'snapshot' and s.get('snap_name') and not SNAP_PREFIX.fullmatch(s['snap_name']):
        return 'Préfixe de snapshot invalide (une lettre, puis lettres, chiffres, - ou _ ; 24 au plus)'
    if s['action'] == 'snapshot':
        keep = s.get('keep_last')
        if keep is not None and (isinstance(keep, bool) or not isinstance(keep, int) or not 1 <= keep <= 100):
            return 'Nombre de snapshots à garder : de 1 à 100'
    return None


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


@bp.route('', methods=['GET'])
@bp.route('/', methods=['GET'])
def list_schedules():
    cluster_id = request.args.get('cluster_id')
    schedules = db.load_schedules(cluster_id=cluster_id)
    return jsonify({'schedules': [_schedule_to_dict(s) for s in schedules]})


@bp.route('', methods=['POST'])
@bp.route('/', methods=['POST'])
def create_schedule():
    body = request.get_json(silent=True) or {}

    # Validation des champs obligatoires
    required = ('name', 'cluster_id', 'vmid', 'node', 'vm_type', 'action', 'hour')
    missing = [f for f in required if f not in body or body[f] is None]
    if missing:
        return jsonify({'error': f'Champs manquants : {missing}'}), 400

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
        'storage': body.get('storage'),
        # Sans limite, les snapshots finissent par remplir le stockage
        'keep_last': body.get('keep_last', 7) if body.get('action') == 'snapshot' else None,
        'hour': int(body['hour']),
        'minute': int(body.get('minute', 0)),
        'days': days_str,
        'enabled': int(body.get('enabled', True)),
        'last_run': None,
    }
    if mistake := _mistake(s):
        return jsonify({'error': mistake}), 400
    db.save_schedule(s)
    logger.info(f'[schedules] Créé: {s["name"]} ({sid})')
    return jsonify({'schedule': _schedule_to_dict(db.get_schedule(sid))}), 201


@bp.route('/<sid>', methods=['PUT'])
def update_schedule(sid):
    existing = db.get_schedule(sid)
    if not existing:
        return jsonify({'error': 'Schedule non trouvé'}), 404

    body = request.get_json(silent=True) or {}

    # Fusionner les modifications
    updated = {**existing}
    for field in ('name', 'cluster_id', 'vmid', 'node', 'vm_type', 'action',
                  'snap_name', 'storage', 'hour', 'minute', 'enabled', 'keep_last'):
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

    if mistake := _mistake(updated):
        return jsonify({'error': mistake}), 400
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

    try:
        return jsonify({'upid': tasks.run(s) or ''})
    except freeze.Frozen as e:
        return jsonify({'error': str(e)}), e.status
