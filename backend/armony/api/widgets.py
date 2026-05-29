# -*- coding: utf-8 -*-
"""
ArmonyProx — API Widgets layout (dashboard personnalisable).

GET  /api/widgets/layout
POST /api/widgets/layout  {layout: [...]}
"""

import logging
from flask import Blueprint, jsonify, request

logger = logging.getLogger('armony.api.widgets')
bp = Blueprint('widgets', __name__, url_prefix='/api/widgets')

DEFAULT_LAYOUT = [
    {'id': 'clusters',  'label': 'Clusters',       'visible': True},
    {'id': 'metrics',   'label': 'Métriques',       'visible': True},
    {'id': 'vms',       'label': 'VMs & Containers','visible': True},
    {'id': 'top_cpu',   'label': 'Top CPU',         'visible': True},
    {'id': 'top_ram',   'label': 'Top RAM',         'visible': True},
    {'id': 'alerts',    'label': 'Alertes récentes','visible': True},
    {'id': 'actions',   'label': 'Actions rapides', 'visible': True},
]

# In-memory store for simplicity (matches frontend localStorage approach)
_layout_store: dict = {}


@bp.route('/layout', methods=['GET'])
def get_layout():
    user_id = request.headers.get('X-User-Id', 'default')
    layout = _layout_store.get(user_id, DEFAULT_LAYOUT)
    return jsonify({'layout': layout})


@bp.route('/layout', methods=['POST'])
def save_layout():
    user_id = request.headers.get('X-User-Id', 'default')
    body = request.get_json(silent=True) or {}
    layout = body.get('layout')
    if not isinstance(layout, list):
        return jsonify({'error': 'layout doit être une liste'}), 400
    _layout_store[user_id] = layout
    return jsonify({'status': 'ok', 'layout': layout})
