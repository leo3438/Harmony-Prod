# -*- coding: utf-8 -*-
"""
Harmony — API plans de reprise (DR).

GET/POST        /api/dr-plans
GET/PUT/DELETE  /api/dr-plans/<id>
POST            /api/dr-plans/<id>/test   contrôle des sauvegardes (voir harmony/dr_check.py)
"""

import uuid

from flask import Blueprint, jsonify, request

from harmony import db, dr_check
from harmony.api.errors import report_errors
from harmony.api.fields import read_texts

bp = Blueprint('dr_plans', __name__, url_prefix='/api/dr-plans')
report_errors(bp)

PRIORITIES = ('critical', 'high', 'medium', 'low')
MAX_MINUTES = 365 * 24 * 60


def _missing():
    return jsonify({'error': 'Plan introuvable'}), 404


def _read(body) -> dict:
    plan = read_texts(body, ('name', 'description', 'steps', 'vm_names', 'responsible', 'priority'))
    if not plan['name']:
        raise ValueError('Nom du plan requis')
    plan['priority'] = plan['priority'] or 'medium'
    if plan['priority'] not in PRIORITIES:
        raise ValueError('Priorité inconnue')
    for field, default in (('rto_minutes', 60), ('rpo_minutes', 240)):
        value = body.get(field, default)
        if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= MAX_MINUTES:
            raise ValueError('RTO et RPO : un nombre de minutes')
        plan[field] = value
    return plan


@bp.route('', methods=['GET'])
def list_plans():
    return jsonify(db.list_dr_plans())


@bp.route('/<plan_id>', methods=['GET'])
def get_plan(plan_id: str):
    plan = db.get_dr_plan(plan_id)
    return jsonify(plan) if plan else _missing()


@bp.route('', methods=['POST'])
def create_plan():
    try:
        plan = _read(request.get_json(silent=True))
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    return jsonify(db.create_dr_plan(str(uuid.uuid4()), plan)), 201


@bp.route('/<plan_id>', methods=['PUT'])
def update_plan(plan_id: str):
    old = db.get_dr_plan(plan_id)
    if not old:
        return _missing()
    try:
        plan = _read(request.get_json(silent=True))
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    if any(plan[k] != old[k] for k in ('vm_names', 'rpo_minutes')):
        plan.update(last_tested=None, test_result=None, test_details='[]')  # le contrôle ne vaut plus
    return jsonify(db.update_dr_plan(plan_id, plan))


@bp.route('/<plan_id>/test', methods=['POST'])
def test_plan(plan_id: str):
    plan = db.get_dr_plan(plan_id)
    if not plan:
        return _missing()
    if not dr_check.machine_names(plan):
        return jsonify({'error': 'Aucune machine dans ce plan'}), 400
    return jsonify(db.save_dr_check(plan_id, dr_check.check(plan)))


@bp.route('/<plan_id>', methods=['DELETE'])
def delete_plan(plan_id: str):
    db.delete_dr_plan(plan_id)
    return jsonify({'ok': True})
