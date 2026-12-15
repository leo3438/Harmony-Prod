"""Décorateur pour protéger les routes de plugins désactivés."""
import functools
import json
from pathlib import Path

from flask import jsonify

MANIFESTS = Path(__file__).parent / 'manifests'


def _name(plugin_id: str) -> str:
    """Nom lisible d'un plugin, tiré de son manifeste (« Zammad » pour plugin-zammad)."""
    for manifest in MANIFESTS.glob('*.json'):
        try:
            data = json.loads(manifest.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            continue
        if data.get('id') == plugin_id:
            return data.get('name') or plugin_id
    return plugin_id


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
                        'error': f'Le plugin {_name(plugin_id)} est désactivé. Activez-le dans la page Plugins.',
                        'code': 'plugin_disabled',
                        'plugin': plugin_id,
                    }), 503
            except Exception:
                pass  # Si DB pas dispo, laisser passer
            return f(*args, **kwargs)
        return wrapper
    return decorator
