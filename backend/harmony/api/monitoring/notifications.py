"""API des canaux de notification (e-mail, Telegram, Slack)."""

import uuid

from flask import Blueprint, jsonify, request

from harmony import db
from harmony.api.errors import report_errors
from harmony.notification import sender

bp = Blueprint('notifications', __name__, url_prefix='/api/notifications')
report_errors(bp)

# Jamais renvoyés : le jeton du bot et l'adresse du webhook donnent le droit d'écrire
SECRET_FIELDS = ('password', 'bot_token', 'webhook_url')


def _safe(channel: dict) -> dict:
    config = {k: ('***' if k in SECRET_FIELDS and v else v) for k, v in channel['config'].items()}
    return {**channel, 'config': config}


@bp.route('/channels', methods=['GET'])
def list_channels():
    return jsonify({'channels': [_safe(c) for c in db.load_notification_channels()]})


@bp.route('/channels', methods=['POST'])
def create_channel():
    body = request.get_json(silent=True) or {}
    if body.get('type') not in sender.SENDERS:
        return jsonify({'error': 'Le type doit être email, telegram ou slack'}), 400
    config = body.get('config')
    if not isinstance(config, dict) or not all(isinstance(v, (str, int, bool)) for v in config.values()):
        return jsonify({'error': 'Configuration invalide'}), 400
    channel = {'id': str(uuid.uuid4()), 'type': body['type'], 'config': config,
               'enabled': bool(body.get('enabled', True))}
    db.save_notification_channel(channel)
    return jsonify({'status': 'ok', 'id': channel['id']}), 201


@bp.route('/channels/<channel_id>', methods=['DELETE'])
def delete_channel(channel_id: str):
    db.delete_notification_channel(channel_id)
    return jsonify({'status': 'deleted'})


@bp.route('/channels/<channel_id>/test', methods=['POST'])
def test_channel(channel_id: str):
    channel = db.get_notification_channel(channel_id)
    if not channel:
        return jsonify({'error': 'Canal introuvable'}), 404
    try:
        sender.dispatch(channel, '[Harmony] Message de test',
                        'Ce canal est bien relié à Harmony : les alertes arriveront ici.')
    except sender.NotificationError as e:
        return jsonify({'error': str(e)}), 502
    return jsonify({'status': 'ok', 'message': 'Message de test envoyé'})
