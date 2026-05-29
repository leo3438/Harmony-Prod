# -*- coding: utf-8 -*-
"""
ArmonyProx — Webhooks Événements VM.

GET    /api/event-webhooks         → liste des webhooks
POST   /api/event-webhooks         → créer un webhook
DELETE /api/event-webhooks/<id>    → supprimer
POST   /api/event-webhooks/test    → envoyer un event test
"""

import uuid
import logging
from datetime import datetime
from flask import Blueprint, jsonify, request
from armony import db
from armony.events import emitter

logger = logging.getLogger('armony.api.event_webhooks')
event_webhooks_bp = Blueprint('event_webhooks', __name__, url_prefix='/api/event-webhooks')


@event_webhooks_bp.route('', methods=['GET'])
def list_webhooks():
    """Liste tous les webhooks enregistrés."""
    try:
        webhooks = db.load_event_webhooks()
        return jsonify(webhooks)
    except Exception as e:
        logger.warning(f'[event_webhooks] list: {e}')
        return jsonify({'error': str(e)}), 500


@event_webhooks_bp.route('', methods=['POST'])
def create_webhook():
    """Crée un nouveau webhook d'événement."""
    body = request.get_json(silent=True) or {}
    name = body.get('name', '').strip()
    url = body.get('url', '').strip()
    events = body.get('events', [])
    webhook_type = body.get('webhook_type', 'generic')

    if not name or not url:
        return jsonify({'error': 'Les champs "name" et "url" sont requis'}), 400
    if not isinstance(events, list):
        return jsonify({'error': 'Le champ "events" doit être une liste'}), 400

    import json
    wh = {
        'id': str(uuid.uuid4()),
        'name': name,
        'url': url,
        'events': json.dumps(events),
        'webhook_type': webhook_type,
        'enabled': 1,
        'created_at': datetime.utcnow().isoformat(),
    }
    try:
        db.save_event_webhook(wh)
        return jsonify({'status': 'created', 'id': wh['id']}), 201
    except Exception as e:
        logger.warning(f'[event_webhooks] create: {e}')
        return jsonify({'error': str(e)}), 500


@event_webhooks_bp.route('/<wh_id>', methods=['DELETE'])
def delete_webhook(wh_id):
    """Supprime un webhook par son ID."""
    try:
        db.delete_event_webhook(wh_id)
        return jsonify({'status': 'deleted'})
    except Exception as e:
        logger.warning(f'[event_webhooks] delete {wh_id}: {e}')
        return jsonify({'error': str(e)}), 500


@event_webhooks_bp.route('/test', methods=['POST'])
def test_webhook():
    """Envoie un événement de test vers tous les webhooks (ou un seul si id fourni)."""
    body = request.get_json(silent=True) or {}
    event = body.get('event', 'vm.start')
    data = body.get('data', {
        'cluster_id': 'test-cluster',
        'vmid': 100,
        'node': 'pve',
        'vm_type': 'qemu',
        'action': 'start',
        'vm_name': 'test-vm',
    })
    try:
        emitter.emit(event, data)
        return jsonify({'status': 'test sent', 'event': event})
    except Exception as e:
        logger.warning(f'[event_webhooks] test: {e}')
        return jsonify({'error': str(e)}), 500
