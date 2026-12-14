# -*- coding: utf-8 -*-
"""Blueprint zammad — intégration Zammad helpdesk."""
import logging
from flask import Blueprint, request, jsonify
from harmony import db
from harmony.api.errors import report_errors
from harmony.api.event_webhooks import _valid_url
from harmony.plugins.guard import require_plugin

bp = Blueprint('zammad', __name__)
report_errors(bp)
logger = logging.getLogger('harmony.api.zammad')
PLUGIN_ID = 'plugin-zammad'

def _format_ticket(client, t: dict) -> dict:
    state = t.get('state')
    return {
        'id': t.get('id', 0),
        'number': str(t.get('number', '')),
        'title': t.get('title', ''),
        # Avec expand, Zammad donne le nom de l'état ; sinon on ne l'invente pas
        'state': state if isinstance(state, str) else 'inconnu',
        'created_at': t.get('created_at', ''),
        'updated_at': t.get('updated_at', ''),
        'url': client.ticket_url(t['id']) if t.get('id') else '',
    }


def _client():
    client = db.get_zammad_client()
    if not client:
        raise NotConfigured("Zammad n'est pas configuré (URL, token, et case « activé »)")
    return client


class NotConfigured(Exception):
    status = 503


@bp.errorhandler(NotConfigured)
def _not_configured(e):
    return jsonify({'error': str(e)}), 503


@bp.route('/api/zammad/config', methods=['GET'])
def get_config():
    try:
        cfg = db.get_zammad_config()
        cfg.pop('token', None)  # masquer le token
        cfg['token'] = '***' if cfg.get('id') else ''
        return jsonify(cfg)
    except Exception as e:
        return jsonify({'url': '', 'group_name': 'Users', 'customer_email': 'harmony@local',
                        'enabled': False, 'auto_alert': True, 'auto_maintenance': True})


@bp.route('/api/zammad/config', methods=['POST'])
def save_config():
    try:
        data = request.get_json() or {}
        # Si token = '***', garder l'ancien
        existing = db.get_zammad_config()
        if data.get('token') == '***':
            data['token'] = existing.get('token', '')
        # L'adresse sert aussi de lien dans la page : rien d'autre que http(s)
        if data.get('url') and not _valid_url(data['url']):
            return jsonify({'error': "Adresse de Zammad invalide : http:// ou https:// attendu"}), 400
        db.save_zammad_config(data)
        return jsonify({'ok': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/api/zammad/test', methods=['POST'])
def test_connection():
    try:
        cfg = db.get_zammad_config()
        if not cfg.get('url') or not cfg.get('token'):
            return jsonify({'success': False, 'message': 'URL ou token non configuré'})
        from harmony.integrations.zammad_client import ZammadClient
        client = ZammadClient(cfg['url'], cfg['token'])
        ok, msg = client.test_connection()
        return jsonify({'success': ok, 'message': msg})
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)})


@bp.route('/api/zammad/tickets', methods=['GET'])
@require_plugin(PLUGIN_ID)
def list_tickets():
    client = _client()
    return jsonify([_format_ticket(client, t) for t in client.list_tickets()])


@bp.route('/api/zammad/tickets/vm/<int:vmid>', methods=['GET'])
@require_plugin(PLUGIN_ID)
def vm_tickets(vmid):
    client = _client()
    return jsonify([_format_ticket(client, t) for t in client.search_tickets_by_tag(f'vm-{vmid}')])


@bp.route('/api/zammad/tickets', methods=['POST'])
@require_plugin(PLUGIN_ID)
def create_ticket():
    data = request.get_json(silent=True) or {}
    title = data.get('title') or 'Ticket Harmony'
    body = data.get('body') or ''
    if not isinstance(title, str) or not isinstance(body, str) or len(title) > 250:
        return jsonify({'error': 'Titre ou texte invalide'}), 400
    vm_id = data.get('vm_id')
    tags = ['harmony']
    if isinstance(vm_id, int) and not isinstance(vm_id, bool):
        tags.append(f'vm-{vm_id}')
    client = _client()
    cfg = db.get_zammad_config()
    result = client.create_ticket(
        title=title, body=body,
        group=cfg.get('group_name') or 'Users',
        customer_email=cfg.get('customer_email') or 'harmony@local',
        tags=tags,
    )
    return jsonify({'id': result['id'], 'number': result['number'], 'title': title,
                    'state': 'new', 'url': result['url'], 'created_at': '', 'updated_at': ''}), 201
