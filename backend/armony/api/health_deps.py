# -*- coding: utf-8 -*-
"""
ArmonyProx — diagnostic des dépendances optionnelles.

GET /api/health/deps  → état des modules optionnels + impact si absent.
Permet de repérer immédiatement une dépendance manquante (ex: reportlab,
qui empêchait le backend de démarrer) plutôt que de la découvrir en runtime.
"""
import importlib
import logging
from flask import Blueprint, jsonify

logger = logging.getLogger('armony.api.health_deps')
bp = Blueprint('health_deps', __name__, url_prefix='/api/health')

# (module, requis ?, fonctionnalité impactée)
OPTIONAL_DEPS = [
    ('paramiko',         False, 'Terminal SSH + features sysadmin réelles (systemd, ps, packages…)'),
    ('flask_sock',       False, 'Terminal SSH WebSocket + proxy console noVNC'),
    ('websocket',        False, 'Proxy WebSocket VNC (websocket-client)'),
    ('reportlab',        False, 'Génération des rapports PDF (clients + sysadmin)'),
    ('cryptography',     True,  'Chiffrement des credentials (Fernet) — requis'),
    ('requests',         True,  'Client HTTP Proxmox — requis'),
    ('apscheduler',      False, 'Rapports planifiés / tâches récurrentes'),
]


@bp.route('/deps', methods=['GET'])
def deps_status():
    results = []
    missing_required = []
    missing_optional = []
    for module, required, feature in OPTIONAL_DEPS:
        try:
            importlib.import_module(module)
            installed = True
        except Exception:
            installed = False
            (missing_required if required else missing_optional).append(module)
        results.append({
            'module': module,
            'installed': installed,
            'required': required,
            'feature': feature,
        })
    return jsonify({
        'deps': results,
        'missing_required': missing_required,
        'missing_optional': missing_optional,
        'healthy': not missing_required,
    })
