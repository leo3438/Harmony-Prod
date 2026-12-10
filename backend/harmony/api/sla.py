# -*- coding: utf-8 -*-
"""Harmony — API disponibilité des VM. GET /api/sla ?cluster_id= &days="""

from flask import Blueprint, jsonify, request

from harmony import availability
from harmony.api.errors import report_errors

bp = Blueprint('sla', __name__, url_prefix='/api/sla')
report_errors(bp)

MAX_DAYS = 90


@bp.route('', methods=['GET'])
def get_sla_overview():
    try:
        days = int(request.args.get('days', 30))
    except ValueError:
        days = 0
    if not 1 <= days <= MAX_DAYS:
        return jsonify({'error': f'Période invalide (1 à {MAX_DAYS} jours)'}), 400
    return jsonify(availability.summary(request.args.get('cluster_id', ''), days))
