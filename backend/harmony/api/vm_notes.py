# -*- coding: utf-8 -*-
from flask import Blueprint, request, jsonify
from harmony import db

bp = Blueprint('vm_notes', __name__, url_prefix='/api/clusters')


@bp.route('/<cluster_id>/vms/<int:vmid>/notes', methods=['GET'])
def get_notes(cluster_id, vmid):
    notes = db.list_vm_notes(cluster_id, vmid)
    return jsonify(notes)


@bp.route('/<cluster_id>/vms/<int:vmid>/notes', methods=['POST'])
def post_note(cluster_id, vmid):
    data = request.json or {}
    body = (data.get('body') or '').strip()
    if not body:
        return jsonify({'error': 'body required'}), 400
    author = data.get('author', 'admin')
    note = db.add_vm_note({'cluster_id': cluster_id, 'vmid': vmid, 'author': author, 'body': body})
    return jsonify(note), 201


@bp.route('/<cluster_id>/vms/<int:vmid>/notes/<note_id>', methods=['DELETE'])
def delete_note(cluster_id, vmid, note_id):
    db.delete_vm_note(note_id)
    return jsonify({'ok': True})
