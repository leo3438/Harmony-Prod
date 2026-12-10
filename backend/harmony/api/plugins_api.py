# -*- coding: utf-8 -*-
"""
Harmony — API marketplace des plugins.

GET  /api/plugins                      → list_plugins_with_state()
GET  /api/plugins/<id>                 → détail d'un plugin
POST /api/plugins/<id>/check           → vérifier statut installation
POST /api/plugins/<id>/enable          → activer
POST /api/plugins/<id>/disable         → désactiver
GET  /api/plugins/<id>/settings        → lire settings (secrets masqués)
PUT  /api/plugins/<id>/settings        → sauvegarder settings
POST /api/plugins/<id>/test            → tester la connexion
"""

import logging
from flask import Blueprint, jsonify, request
from harmony.plugins import marketplace

logger = logging.getLogger('harmony.api.plugins')
marketplace_bp = Blueprint('marketplace', __name__, url_prefix='/api')


@marketplace_bp.route('/plugins', methods=['GET'])
def list_plugins():
    try:
        plugins = marketplace.list_plugins_with_state()
        return jsonify(plugins)
    except Exception as e:
        logger.warning(f'list_plugins: {e}')
        return jsonify({'error': str(e)}), 500


@marketplace_bp.route('/plugins/<plugin_id>', methods=['GET'])
def get_plugin(plugin_id):
    try:
        plugin = marketplace.get_plugin(plugin_id)
        if not plugin:
            return jsonify({'error': 'Plugin introuvable'}), 404
        return jsonify(plugin)
    except Exception as e:
        logger.warning(f'get_plugin {plugin_id}: {e}')
        return jsonify({'error': str(e)}), 500


@marketplace_bp.route('/plugins/<plugin_id>/check', methods=['POST'])
def check_plugin(plugin_id):
    try:
        result = marketplace.check_plugin(plugin_id)
        return jsonify(result)
    except Exception as e:
        logger.warning(f'check_plugin {plugin_id}: {e}')
        return jsonify({'error': str(e)}), 500


@marketplace_bp.route('/plugins/<plugin_id>/enable', methods=['POST'])
def enable_plugin(plugin_id):
    try:
        from harmony.db import set_plugin_enabled
        set_plugin_enabled(plugin_id, True)
        return jsonify({'status': 'enabled', 'plugin': plugin_id})
    except Exception as e:
        logger.warning(f'enable_plugin {plugin_id}: {e}')
        return jsonify({'error': str(e)}), 500


@marketplace_bp.route('/plugins/<plugin_id>/disable', methods=['POST'])
def disable_plugin(plugin_id):
    try:
        from harmony.db import set_plugin_enabled
        set_plugin_enabled(plugin_id, False)
        return jsonify({'status': 'disabled', 'plugin': plugin_id})
    except Exception as e:
        logger.warning(f'disable_plugin {plugin_id}: {e}')
        return jsonify({'error': str(e)}), 500


@marketplace_bp.route('/plugins/<plugin_id>/settings', methods=['GET'])
def get_plugin_settings_route(plugin_id):
    try:
        from harmony.db import get_plugin_settings
        settings = get_plugin_settings(plugin_id)
        # Masquer les champs 'secret' dans la réponse
        plugin = marketplace.get_plugin(plugin_id)
        if plugin:
            for field in plugin.get('settings_schema', []):
                if field.get('type') == 'secret' and field['key'] in settings:
                    settings[field['key']] = '***'
        return jsonify(settings)
    except Exception as e:
        logger.warning(f'get_plugin_settings {plugin_id}: {e}')
        return jsonify({}), 200


@marketplace_bp.route('/plugins/<plugin_id>/settings', methods=['PUT'])
def save_plugin_settings_route(plugin_id):
    try:
        from harmony.db import save_plugin_settings, get_plugin_settings
        body = request.get_json(silent=True) or {}
        # Ne pas écraser les secrets masqués '***'
        existing = get_plugin_settings(plugin_id)
        merged = {**existing}
        for k, v in body.items():
            if v != '***':
                merged[k] = v
        save_plugin_settings(plugin_id, merged)
        return jsonify({'status': 'saved'})
    except Exception as e:
        logger.warning(f'save_plugin_settings {plugin_id}: {e}')
        return jsonify({'error': str(e)}), 500


@marketplace_bp.route('/plugins/<plugin_id>/test', methods=['POST'])
def test_plugin(plugin_id):
    """Teste la connexion d'un plugin selon son type."""
    try:
        if plugin_id == 'plugin-zammad':
            from harmony.db import get_zammad_config
            cfg = get_zammad_config()
            if not cfg.get('url') or not cfg.get('token'):
                return jsonify({'success': False, 'message': 'URL ou token non configuré'})
            try:
                from harmony.integrations.zammad_client import ZammadClient
                client = ZammadClient(cfg['url'], cfg['token'])
                ok, msg = client.test_connection()
                return jsonify({'success': ok, 'message': msg})
            except Exception as e:
                return jsonify({'success': False, 'message': str(e)})
        # Fallback générique
        return jsonify({'success': True, 'message': 'Test non implémenté pour ce plugin (démo OK)'})
    except Exception as e:
        logger.warning(f'test_plugin {plugin_id}: {e}')
        return jsonify({'success': False, 'message': str(e)})
