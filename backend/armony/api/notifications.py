# -*- coding: utf-8 -*-
"""
ArmonyProx — API Notifications (canaux email/telegram/slack).

GET    /api/notifications/channels
POST   /api/notifications/channels
DELETE /api/notifications/channels/<id>
POST   /api/notifications/channels/<id>/test
"""

import logging
import uuid
from flask import Blueprint, jsonify, request
from armony import db
from armony.notification.sender import sender

logger = logging.getLogger('armony.api.notifications')
bp = Blueprint('notifications', __name__, url_prefix='/api/notifications')


@bp.route('/channels', methods=['GET'])
def list_channels():
    try:
        channels = db.load_notification_channels()
        # Ne pas exposer les secrets en clair dans la liste
        safe = []
        for ch in channels:
            import json as _json
            cfg = ch.get('config', {})
            if isinstance(cfg, str):
                try:
                    cfg = _json.loads(cfg)
                except Exception:
                    cfg = {}
            safe_cfg = {k: ('***' if k in ('password', 'bot_token', 'webhook_url') else v)
                        for k, v in cfg.items()}
            safe.append({**ch, 'config': safe_cfg})
        return jsonify({'channels': safe})
    except Exception as e:
        logger.warning(f'[notifications] list_channels: {e}')
        return jsonify({'channels': []})


@bp.route('/channels', methods=['POST'])
def create_channel():
    body = request.get_json(silent=True) or {}
    ch_type = body.get('type', '').strip()
    if ch_type not in ('email', 'telegram', 'slack'):
        return jsonify({'error': 'type doit être email, telegram ou slack'}), 400

    import json as _json
    config = body.get('config', {})
    channel = {
        'id': str(uuid.uuid4()),
        'type': ch_type,
        'config': _json.dumps(config) if isinstance(config, dict) else str(config),
        'enabled': int(body.get('enabled', True)),
    }
    try:
        db.save_notification_channel(channel)
        return jsonify({'status': 'ok', 'id': channel['id']}), 201
    except Exception as e:
        logger.warning(f'[notifications] create_channel: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/channels/<channel_id>', methods=['DELETE'])
def delete_channel(channel_id: str):
    try:
        db.delete_notification_channel(channel_id)
        return jsonify({'status': 'deleted'})
    except Exception as e:
        logger.warning(f'[notifications] delete_channel: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/channels/<channel_id>/test', methods=['POST'])
def test_channel(channel_id: str):
    try:
        channel = db.get_notification_channel(channel_id)
    except Exception:
        channel = None

    if not channel:
        return jsonify({'error': 'Canal non trouvé'}), 404

    import json as _json
    config = channel.get('config', {})
    if isinstance(config, str):
        try:
            config = _json.loads(config)
        except Exception:
            config = {}

    ch = {**channel, 'config': config}
    ok = sender.dispatch(ch, 'ArmonyProx — Test', 'Ceci est un message de test envoyé depuis ArmonyProx.')
    if ok:
        return jsonify({'status': 'ok', 'message': 'Message test envoyé avec succès'})
    else:
        return jsonify({'status': 'error', 'message': 'Échec de l\'envoi — vérifiez la configuration'}), 500
