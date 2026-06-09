# -*- coding: utf-8 -*-
"""
ArmonyProx — API gestion des clients (multi-tenant).

GET    /api/clients                     liste des clients
POST   /api/clients                     créer un client
GET    /api/clients/<id>                détail d'un client
PUT    /api/clients/<id>                mettre à jour
DELETE /api/clients/<id>                supprimer

GET    /api/clients/<id>/resources      VMs assignées au client
POST   /api/clients/<id>/resources      assigner une VM
DELETE /api/clients/<id>/resources/<rid>  désassigner
"""

import uuid
import logging
from flask import Blueprint, jsonify, request

from armony import db

logger = logging.getLogger('armony.api.clients')
bp = Blueprint('clients', __name__, url_prefix='/api/clients')


@bp.route('', methods=['GET'])
def list_clients():
    clients = db.list_clients()
    for c in clients:
        resources = db.get_client_resources(c['id'])
        c['vm_count'] = len(resources)
    return jsonify(clients)


@bp.route('', methods=['POST'])
def create_client():
    body = request.get_json(silent=True) or {}
    name = body.get('name', '').strip()
    if not name:
        return jsonify({'error': 'name requis'}), 400
    client = {
        'id': str(uuid.uuid4()),
        'name': name,
        'company': body.get('company', ''),
        'email': body.get('email', ''),
        'phone': body.get('phone', ''),
        'address': body.get('address', ''),
        'notes': body.get('notes', ''),
        'color': body.get('color', '#6366f1'),
    }
    db.save_client(client)
    logger.info(f'[clients] créé: {client["id"]} {name}')
    return jsonify(client), 201


@bp.route('/<client_id>', methods=['GET'])
def get_client(client_id: str):
    c = db.get_client(client_id)
    if not c:
        return jsonify({'error': 'introuvable'}), 404
    c['resources'] = db.get_client_resources(client_id)
    c['vm_count'] = len(c['resources'])
    return jsonify(c)


@bp.route('/<client_id>', methods=['PUT'])
def update_client(client_id: str):
    existing = db.get_client(client_id)
    if not existing:
        return jsonify({'error': 'introuvable'}), 404
    body = request.get_json(silent=True) or {}
    updated = {**existing, **body, 'id': client_id}
    if not updated.get('name', '').strip():
        return jsonify({'error': 'name requis'}), 400
    db.save_client(updated)
    return jsonify(updated)


@bp.route('/<client_id>', methods=['DELETE'])
def delete_client(client_id: str):
    if not db.get_client(client_id):
        return jsonify({'error': 'introuvable'}), 404
    db.delete_client(client_id)
    return jsonify({'status': 'ok'})


@bp.route('/<client_id>/resources', methods=['GET'])
def get_resources(client_id: str):
    if not db.get_client(client_id):
        return jsonify({'error': 'introuvable'}), 404
    resources = db.get_client_resources(client_id)
    return jsonify(resources)


@bp.route('/<client_id>/resources', methods=['POST'])
def assign_resource(client_id: str):
    if not db.get_client(client_id):
        return jsonify({'error': 'introuvable'}), 404
    body = request.get_json(silent=True) or {}
    required = ['cluster_id', 'node', 'vmid']
    for field in required:
        if not body.get(field):
            return jsonify({'error': f'{field} requis'}), 400
    resource = {
        'id': str(uuid.uuid4()),
        'client_id': client_id,
        'cluster_id': body['cluster_id'],
        'node': body['node'],
        'vmid': int(body['vmid']),
        'vmtype': body.get('vmtype', 'qemu'),
        'vm_name': body.get('vm_name', ''),
    }
    db.assign_resource_to_client(resource)
    return jsonify(resource), 201


@bp.route('/<client_id>/resources/<resource_id>', methods=['DELETE'])
def unassign_resource(client_id: str, resource_id: str):
    db.unassign_resource(resource_id)
    return jsonify({'status': 'ok'})
