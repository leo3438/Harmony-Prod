# -*- coding: utf-8 -*-
"""Décorateur pour protéger les routes de plugins désactivés."""
import functools
from flask import jsonify


def require_plugin(plugin_id: str):
    """
    Décorateur Flask : retourne 503 si le plugin est désactivé.

    Usage:
        @bp.route('/api/zammad/tickets')
        @require_plugin('plugin-zammad')
        def list_tickets():
            ...
    """
    def decorator(f):
        @functools.wraps(f)
        def wrapper(*args, **kwargs):
            try:
                from harmony.db import is_plugin_enabled
                if not is_plugin_enabled(plugin_id):
                    return jsonify({
                        'error': 'plugin_disabled',
                        'plugin': plugin_id,
                        'message': f'Le plugin {plugin_id} est désactivé. Activez-le dans le marketplace.'
                    }), 503
            except Exception:
                pass  # Si DB pas dispo, laisser passer
            return f(*args, **kwargs)
        return wrapper
    return decorator
