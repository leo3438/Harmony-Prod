# -*- coding: utf-8 -*-
"""
ArmonyProx — API Change Freeze (gel des changements).

GET    /api/change-freeze          → liste tous les gels
POST   /api/change-freeze          → créer un gel
DELETE /api/change-freeze/<id>     → supprimer un gel
GET    /api/change-freeze/active   → retourner le gel actif ou null
"""

import uuid
import logging
from datetime import datetime, timezone
from flask import Blueprint, jsonify, request
from armony import db

logger = logging.getLogger('armony.api.change_freeze')
bp = Blueprint('change_freeze', __name__, url_prefix='/api/change-freeze')


@bp.route('', methods=['GET'])
def list_freezes():
    """Liste tous les gels des changements."""
    try:
        freezes = db.list_change_freezes()
        return jsonify(freezes)
    except Exception as e:
        logger.warning(f'[change_freeze] list error: {e}')
        return jsonify([])


@bp.route('', methods=['POST'])
def create_freeze():
    """Créer un nouveau gel des changements."""
    body = request.get_json(silent=True) or {}
    title = (body.get('title') or '').strip()
    start_dt = (body.get('start_dt') or '').strip()
    end_dt = (body.get('end_dt') or '').strip()

    if not title or not start_dt or not end_dt:
        return jsonify({'error': 'title, start_dt et end_dt sont requis'}), 400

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
    try:
        freeze = db.get_active_freeze()
        return jsonify(freeze)
    except Exception as e:
        logger.warning(f'[change_freeze] active error: {e}')
        return jsonify(None)


@bp.route('/<freeze_id>', methods=['DELETE'])
def delete_freeze(freeze_id):
    """Supprime un gel des changements."""
    try:
        db.delete_change_freeze(freeze_id)
        return jsonify({'status': 'deleted'})
    except Exception as e:
        logger.warning(f'[change_freeze] delete error: {e}')
        return jsonify({'error': str(e)}), 500
