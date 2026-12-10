# -*- coding: utf-8 -*-
"""
Harmony — API des serveurs connus (voir harmony/trust.py).

GET  /api/trusted-servers          {ssh: [...], tls: [...]}
POST /api/trusted-servers/forget   {kind: 'ssh', host} ou {kind: 'tls', host, port}
"""

import logging

from flask import Blueprint, jsonify, request

from harmony import db, trust
from harmony.api.errors import report_errors

logger = logging.getLogger('harmony.api.trust')
bp = Blueprint('trust', __name__, url_prefix='/api/trusted-servers')
report_errors(bp)


@bp.route('', methods=['GET'])
def list_servers():
    return jsonify({'ssh': trust.list_ssh(), 'tls': db.list_trusted_certificates()})


@bp.route('/forget', methods=['POST'])
def forget():
    body = request.get_json(silent=True) or {}
    kind, host, port = body.get('kind'), body.get('host'), body.get('port')
    if not isinstance(host, str) or kind not in ('ssh', 'tls') or (kind == 'tls' and not isinstance(port, int)):
        return jsonify({'error': 'Serveur invalide'}), 400
    if kind == 'ssh':
        trust.forget_ssh(host)
    else:
        db.forget_certificate(host, port)
    logger.warning('[trust] identité oubliée : %s %r', kind, host)
    return jsonify({'ok': True})
