# -*- coding: utf-8 -*-
from flask import Blueprint, request, jsonify
from harmony import db
from harmony.api.errors import report_errors

bp = Blueprint('runbooks', __name__, url_prefix='/api/runbooks')
report_errors(bp)

@bp.route('', methods=['GET'])
def list_rbs():
    return jsonify(db.list_runbooks())


@bp.route('/<rb_id>', methods=['GET'])
def get_rb(rb_id: str):
    rb = db.get_runbook(rb_id)
    if not rb:
        return jsonify({'error': 'not found'}), 404
    return jsonify(rb)


@bp.route('', methods=['POST'])
def create_rb():
    data = request.json or {}
    if not data.get('title'):
        return jsonify({'error': 'title required'}), 400
    rb = db.save_runbook(data)
    return jsonify(rb), 201


@bp.route('/<rb_id>', methods=['PUT'])
def update_rb(rb_id: str):
    data = request.json or {}
    data['id'] = rb_id
    return jsonify(db.save_runbook(data))


@bp.route('/<rb_id>', methods=['DELETE'])
def delete_rb(rb_id: str):
    db.delete_runbook(rb_id)
    return jsonify({'ok': True})
