# -*- coding: utf-8 -*-
from flask import Blueprint, request, jsonify
from harmony import db

bp = Blueprint('ssl_certs', __name__, url_prefix='/api/ssl-certs')


@bp.route('', methods=['GET'])
def list_certs():
    return jsonify(db.list_ssl_certs())


@bp.route('', methods=['POST'])
def create_cert():
    data = request.json or {}
    if not data.get('domain') or not data.get('expires_at'):
        return jsonify({'error': 'domain and expires_at required'}), 400
    cert = db.save_ssl_cert(data)
    return jsonify(cert), 201


@bp.route('/<cert_id>', methods=['PUT'])
def update_cert(cert_id: str):
    data = request.json or {}
    data['id'] = cert_id
    cert = db.save_ssl_cert(data)
    return jsonify(cert)


@bp.route('/<cert_id>', methods=['DELETE'])
def delete_cert(cert_id: str):
    db.delete_ssl_cert(cert_id)
    return jsonify({'ok': True})
