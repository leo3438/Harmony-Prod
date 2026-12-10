# -*- coding: utf-8 -*-
"""
Harmony — Webhooks Événements.

GET    /api/event-webhooks             liste
POST   /api/event-webhooks             créer
PATCH  /api/event-webhooks/<id>        activer ou désactiver {enabled}
POST   /api/event-webhooks/<id>/test   envoyer un événement de test
DELETE /api/event-webhooks/<id>        supprimer
"""

import json
import uuid
from datetime import datetime, timezone
from urllib.parse import urlsplit

from flask import Blueprint, jsonify, request

from harmony import db
from harmony.api.errors import report_errors
from harmony.events import emitter

event_webhooks_bp = Blueprint('event_webhooks', __name__, url_prefix='/api/event-webhooks')
report_errors(event_webhooks_bp)

NOT_FOUND = {'error': 'Webhook introuvable'}


def _public(wh: dict) -> dict:
    return {**wh, 'events': json.loads(wh['events'] or '[]'), 'enabled': bool(wh['enabled'])}


def _valid_url(url) -> bool:
    try:
        parts = urlsplit(url)
        return parts.scheme in ('http', 'https') and bool(parts.hostname)
    except (ValueError, AttributeError, TypeError):
        return False


@event_webhooks_bp.route('', methods=['GET'])
def list_webhooks():
    return jsonify([_public(wh) for wh in db.load_event_webhooks()])


@event_webhooks_bp.route('', methods=['POST'])
def create_webhook():
    body = request.get_json(silent=True) or {}
    name, url, events = str(body.get('name') or '').strip(), str(body.get('url') or '').strip(), body.get('events')
    webhook_type = body.get('webhook_type', 'generic')
    if not name:
        return jsonify({'error': 'Le nom est requis'}), 400
    if not _valid_url(url):
        return jsonify({'error': "L'adresse doit commencer par http:// ou https://"}), 400
    if webhook_type not in emitter.TYPES:
        return jsonify({'error': 'Type de webhook inconnu'}), 400
    if not isinstance(events, list) or not events or not all(e in emitter.EVENTS for e in events):
        return jsonify({'error': 'Choisir au moins un événement connu'}), 400
    wh = {
        'id': str(uuid.uuid4()),
        'name': name,
        'url': url,
        'events': json.dumps(events),
        'webhook_type': webhook_type,
        'enabled': 1,
        'created_at': datetime.now(timezone.utc).isoformat(),
    }
    db.save_event_webhook(wh)
    return jsonify(_public(wh)), 201


@event_webhooks_bp.route('/<wh_id>', methods=['PATCH'])
def toggle_webhook(wh_id):
    wh = db.get_event_webhook(wh_id)
    if not wh:
        return jsonify(NOT_FOUND), 404
    enabled = (request.get_json(silent=True) or {}).get('enabled')
    if not isinstance(enabled, bool):
        return jsonify({'error': '"enabled" doit être true ou false'}), 400
    wh['enabled'] = int(enabled)
    db.save_event_webhook(wh)
    return jsonify(_public(wh))


@event_webhooks_bp.route('/<wh_id>/test', methods=['POST'])
def test_webhook(wh_id):
    wh = db.get_event_webhook(wh_id)
    if not wh:
        return jsonify(NOT_FOUND), 404
    try:
        emitter.send(wh, 'test', {'message': 'Test envoyé par Harmony'})
    except emitter.WebhookError as e:
        return jsonify({'error': str(e)}), 502
    return jsonify({'ok': True})


@event_webhooks_bp.route('/<wh_id>', methods=['DELETE'])
def delete_webhook(wh_id):
    if not db.get_event_webhook(wh_id):
        return jsonify(NOT_FOUND), 404
    db.delete_event_webhook(wh_id)
    return jsonify({'status': 'deleted'})
