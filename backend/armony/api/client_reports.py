# -*- coding: utf-8 -*-
"""
ArmonyProx — API rapports planifiés par client.

GET    /api/clients/<id>/reports             liste des configs de rapport
POST   /api/clients/<id>/reports             créer une config
PUT    /api/clients/<id>/reports/<rid>       modifier
DELETE /api/clients/<id>/reports/<rid>       supprimer
POST   /api/clients/<id>/reports/<rid>/run   générer maintenant
GET    /api/clients/<id>/reports/history     historique
GET    /api/reports/history/<hid>/download   télécharger un rapport

GET    /api/smtp                             config SMTP
POST   /api/smtp                             sauvegarder config SMTP
POST   /api/smtp/test                        envoyer un email de test
"""

import uuid
import logging
from flask import Blueprint, jsonify, request, Response

from armony import db

logger = logging.getLogger('armony.api.client_reports')
bp = Blueprint('client_reports', __name__)
smtp_bp = Blueprint('smtp', __name__, url_prefix='/api/smtp')


# ── Configs de rapport par client ────────────────────────────────────────────

@bp.route('/api/clients/<client_id>/reports', methods=['GET'])
def list_reports(client_id: str):
    if not db.get_client(client_id):
        return jsonify({'error': 'introuvable'}), 404
    configs = db.list_report_configs(client_id)
    return jsonify(configs)


@bp.route('/api/clients/<client_id>/reports', methods=['POST'])
def create_report(client_id: str):
    if not db.get_client(client_id):
        return jsonify({'error': 'introuvable'}), 404
    body = request.get_json(silent=True) or {}
    if not body.get('name', '').strip():
        return jsonify({'error': 'name requis'}), 400
    cfg = {
        'id': str(uuid.uuid4()),
        'client_id': client_id,
        'name': body['name'].strip(),
        'frequency': body.get('frequency', 'monthly'),
        'send_email': bool(body.get('send_email', False)),
        'email': body.get('email', ''),
        'include_vms': bool(body.get('include_vms', True)),
        'include_costs': bool(body.get('include_costs', True)),
        'enabled': bool(body.get('enabled', True)),
    }
    db.save_report_config(cfg)
    return jsonify(cfg), 201


@bp.route('/api/clients/<client_id>/reports/<report_id>', methods=['PUT'])
def update_report(client_id: str, report_id: str):
    existing = db.get_report_config(report_id)
    if not existing or existing['client_id'] != client_id:
        return jsonify({'error': 'introuvable'}), 404
    body = request.get_json(silent=True) or {}
    updated = {**existing, **body, 'id': report_id, 'client_id': client_id}
    db.save_report_config(updated)
    return jsonify(updated)


@bp.route('/api/clients/<client_id>/reports/<report_id>', methods=['DELETE'])
def delete_report(client_id: str, report_id: str):
    existing = db.get_report_config(report_id)
    if not existing or existing['client_id'] != client_id:
        return jsonify({'error': 'introuvable'}), 404
    db.delete_report_config(report_id)
    return jsonify({'status': 'ok'})


@bp.route('/api/clients/<client_id>/reports/<report_id>/run', methods=['POST'])
def run_report(client_id: str, report_id: str):
    existing = db.get_report_config(report_id)
    if not existing or existing['client_id'] != client_id:
        return jsonify({'error': 'introuvable'}), 404
    try:
        from armony.reports.generator import generate_and_store
        hist_id = generate_and_store(report_id)
        return jsonify({'status': 'ok', 'report_id': hist_id})
    except Exception as e:
        logger.warning(f'[client_reports] Erreur génération {report_id}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/api/clients/<client_id>/reports/history', methods=['GET'])
def report_history(client_id: str):
    if not db.get_client(client_id):
        return jsonify({'error': 'introuvable'}), 404
    history = db.list_report_history(client_id=client_id)
    return jsonify(history)


@bp.route('/api/reports/history/<hist_id>/download', methods=['GET'])
def download_report(hist_id: str):
    entry = db.get_report_content(hist_id)
    if not entry:
        return jsonify({'error': 'introuvable'}), 404
    return Response(
        entry['content'],
        mimetype='text/html; charset=utf-8',
        headers={'Content-Disposition': f'attachment; filename="rapport-{hist_id[:8]}.html"'}
    )


# ── Config SMTP ───────────────────────────────────────────────────────────────

@smtp_bp.route('', methods=['GET'])
def get_smtp():
    cfg = db.get_smtp_config()
    cfg.pop('password', None)  # ne pas exposer le mot de passe
    return jsonify(cfg)


@smtp_bp.route('', methods=['POST'])
def save_smtp():
    body = request.get_json(silent=True) or {}
    # Si le password est vide, conserver l'ancien
    if not body.get('password'):
        existing = db.get_smtp_config()
        body['password'] = existing.get('password', '')
    db.save_smtp_config(body)
    return jsonify({'status': 'ok'})


@smtp_bp.route('/test', methods=['POST'])
def test_smtp():
    body = request.get_json(silent=True) or {}
    to = body.get('to', '')
    if not to:
        return jsonify({'error': 'email destinataire requis'}), 400
    try:
        from armony.reports.generator import send_report_email
        send_report_email(to, 'Test ArmonyProx', '<h2>Test SMTP ArmonyProx</h2><p>La configuration SMTP fonctionne correctement.</p>')
        return jsonify({'status': 'ok'})
    except Exception as e:
        return jsonify({'error': str(e)}), 500
