# -*- coding: utf-8 -*-
"""
ArmonyProx — API Audit log.

GET    /api/audit   — liste les entrées (?limit=200&method=POST)
DELETE /api/audit   — vider le log
"""

import logging
from flask import Blueprint, jsonify, request
from armony import db

logger = logging.getLogger('armony.api.audit')
bp = Blueprint('audit', __name__, url_prefix='/api/audit')


@bp.route('/', methods=['GET'])
def list_audit():
    try:
        limit = int(request.args.get('limit', 200))
    except (ValueError, TypeError):
        limit = 200
    method_filter = request.args.get('method', '').strip().upper() or None
    entries = db.load_audit_log(limit=limit, method_filter=method_filter)
    return jsonify({'entries': entries})


@bp.route('/', methods=['DELETE'])
def clear_audit():
    db.clear_audit_log()
    logger.info('[audit] Log vidé')
    return jsonify({'status': 'cleared'})
