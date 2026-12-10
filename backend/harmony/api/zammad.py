# -*- coding: utf-8 -*-
"""Blueprint zammad — intégration Zammad helpdesk."""
import logging
from flask import Blueprint, request, jsonify
from harmony import db
from harmony.plugins.guard import require_plugin

bp = Blueprint('zammad', __name__)
logger = logging.getLogger('harmony.api.zammad')
PLUGIN_ID = 'plugin-zammad'

DEMO_TICKETS = [
    {'id': 1, 'number': '10001', 'title': '[Demo] CPU pve02 > 90%', 'state': 'open', 'created_at': '2026-05-27T10:00:00', 'updated_at': '2026-05-27T10:00:00', 'url': '#'},
    {'id': 2, 'number': '10002', 'title': '[Demo] Maintenance pve01', 'state': 'open', 'created_at': '2026-05-26T08:00:00', 'updated_at': '2026-05-26T08:00:00', 'url': '#'},
    {'id': 3, 'number': '10003', 'title': '[Demo] Disk usage > 85%', 'state': 'pending', 'created_at': '2026-05-25T15:30:00', 'updated_at': '2026-05-25T15:30:00', 'url': '#'},
]


def _format_ticket(t: dict) -> dict:
    return {
        'id': t.get('id', 0),
        'number': str(t.get('number', '')),
        'title': t.get('title', ''),
        'state': t.get('state_id', t.get('state', 'open')),
        'created_at': t.get('created_at', ''),
        'updated_at': t.get('updated_at', ''),
        'url': t.get('url', ''),
    }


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
    try:
        client = db.get_zammad_client()
        if not client:
            return jsonify(DEMO_TICKETS)
        tickets = client.list_tickets()
        return jsonify([_format_ticket(t) for t in tickets])
    except Exception:
        return jsonify(DEMO_TICKETS), 200


@bp.route('/api/zammad/tickets/vm/<int:vmid>', methods=['GET'])
@require_plugin(PLUGIN_ID)
def vm_tickets(vmid):
    try:
        client = db.get_zammad_client()
        if not client:
            return jsonify([t for t in DEMO_TICKETS if str(vmid) in t['title']])
        tickets = client.search_tickets_by_tag(f'vm-{vmid}')
        return jsonify([_format_ticket(t) for t in tickets])
    except Exception:
        return jsonify([]), 200


@bp.route('/api/zammad/tickets', methods=['POST'])
@require_plugin(PLUGIN_ID)
def create_ticket():
    try:
        data = request.get_json() or {}
        title = data.get('title', 'Ticket Harmony')
        body = data.get('body', '')
        vm_id = data.get('vm_id')

        tags = ['harmony']
        if vm_id:
            tags.append(f'vm-{vm_id}')

        client = db.get_zammad_client()
        if not client:
            demo = {'id': 9999, 'number': '99999', 'title': title, 'state': 'open',
                    'created_at': '2026-05-28T00:00:00', 'updated_at': '2026-05-28T00:00:00', 'url': '#'}
            return jsonify(demo), 201

        cfg = db.get_zammad_config()
        result = client.create_ticket(
            title=title, body=body,
            group=cfg.get('group_name', 'Users'),
            customer_email=cfg.get('customer_email', 'harmony@local'),
            tags=tags,
        )
        return jsonify({'id': result['id'], 'number': str(result['number']), 'title': title,
                        'state': 'open', 'url': result['url']}), 201
    except Exception as e:
        return jsonify({'error': str(e)}), 500
