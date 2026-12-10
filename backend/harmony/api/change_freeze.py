# -*- coding: utf-8 -*-
"""
Harmony — API Change Freeze (gel des changements).

GET    /api/change-freeze          → liste tous les gels
POST   /api/change-freeze          → créer un gel
DELETE /api/change-freeze/<id>     → supprimer un gel
GET    /api/change-freeze/active   → retourner le gel actif ou null
"""

import uuid
import logging
from datetime import datetime, timezone
from flask import Blueprint, jsonify, request
from harmony import db
from harmony.api.errors import report_errors

logger = logging.getLogger('harmony.api.change_freeze')
bp = Blueprint('change_freeze', __name__, url_prefix='/api/change-freeze')
report_errors(bp)


@bp.route('', methods=['GET'])
def list_freezes():
    """Liste tous les gels des changements."""
    return jsonify(db.list_change_freezes())


@bp.route('', methods=['POST'])
def create_freeze():
    """Créer un nouveau gel des changements."""
    body = request.get_json(silent=True) or {}
    title = (body.get('title') or '').strip()
    start_dt = (body.get('start_dt') or '').strip()
    end_dt = (body.get('end_dt') or '').strip()

    if not title or not start_dt or not end_dt:
        return jsonify({'error': 'title, start_dt et end_dt sont requis'}), 400

    try:
        # En UTC, « 2026-12-24T18:00 »
        valid = all(datetime.fromisoformat(d).tzinfo is None and len(d) == 16 for d in (start_dt, end_dt)) \
            and start_dt < end_dt
    except ValueError:
        valid = False
    if not valid:
        return jsonify({'error': 'La fin doit être après le début'}), 400
    if body.get('severity', 'soft') not in ('soft', 'hard'):
        return jsonify({'error': 'Sévérité inconnue'}), 400

    freeze = {
        'id': str(uuid.uuid4()),
        'title': title,
        'start_dt': start_dt,
        'end_dt': end_dt,
        'reason': body.get('reason', ''),
        'severity': body.get('severity', 'soft'),
        'created_by': 'admin',
        'created_at': datetime.now(timezone.utc).isoformat(),
    }
    db.save_change_freeze(freeze)
    logger.info(f'[change_freeze] créé: {title}')
    return jsonify(freeze), 201


@bp.route('/active', methods=['GET'])
def get_active():
    """Retourne le gel actif maintenant, ou null."""
    return jsonify(db.get_active_freeze())


@bp.route('/<freeze_id>', methods=['DELETE'])
def delete_freeze(freeze_id):
    """Supprime un gel des changements."""
    db.delete_change_freeze(freeze_id)
    return jsonify({'status': 'deleted'})
