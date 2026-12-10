# -*- coding: utf-8 -*-
import uuid, datetime, json
from flask import Blueprint, request, jsonify
from harmony import db
from harmony.api.errors import report_errors

bp = Blueprint('dr_plans', __name__, url_prefix='/api/dr-plans')
report_errors(bp)

@bp.route('', methods=['GET'])
def list_plans():
    return jsonify(db.list_dr_plans())


@bp.route('/<plan_id>', methods=['GET'])
def get_plan(plan_id: str):
    p = db.get_dr_plan(plan_id)
    if not p:
        return jsonify({'error': 'not found'}), 404
    return jsonify(p)


@bp.route('', methods=['POST'])
def create_plan():
    data = request.json or {}
    if not data.get('name'):
        return jsonify({'error': 'name required'}), 400
    data['id'] = str(uuid.uuid4())
    data['created_at'] = datetime.datetime.utcnow().isoformat()
    data.setdefault('test_result', None)
    data.setdefault('last_tested', None)
    return jsonify(db.save_dr_plan(data)), 201


@bp.route('/<plan_id>', methods=['PUT'])
def update_plan(plan_id: str):
    data = request.json or {}
    data['id'] = plan_id
    return jsonify(db.save_dr_plan(data))


@bp.route('/<plan_id>/test', methods=['POST'])
def test_plan(plan_id: str):
    db.update_dr_plan_tested(plan_id)
    return jsonify({'ok': True, 'message': 'Plan marqué comme testé'})


@bp.route('/<plan_id>', methods=['DELETE'])
def delete_plan(plan_id: str):
    db.delete_dr_plan(plan_id)
    return jsonify({'ok': True})
