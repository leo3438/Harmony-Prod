"""
Contrôle d'accès central.

Refus par défaut : toute route (HTTP ou WebSocket) exige une session valide,
sauf celles de PUBLIC_ENDPOINTS. Une nouvelle route est donc protégée d'office.
Les droits de chaque rôle sont définis dans harmony/auth/roles.py.
"""

import logging
import os
from urllib.parse import urlsplit

from flask import g, jsonify, request

from harmony.auth import manager as auth_mgr
from harmony.auth.roles import is_allowed

logger = logging.getLogger('harmony.auth.guard')

SESSION_COOKIE = 'harmony_session'

# Une clé volée ne doit pas pouvoir s'en fabriquer d'autres, ni créer de compte
KEY_FORBIDDEN = frozenset({'auth', 'apikeys', 'client_credentials', 'trust'})

PUBLIC_ENDPOINTS = frozenset({
    'auth.login',
    'auth.logout',
    'auth.oidc_status',
    'auth.oidc_authorize',
    'auth.oidc_callback',
    'auth.oidc_session',
    'health',
})


def auth_enabled() -> bool:
    """Actif par défaut ; seule une désactivation explicite ouvre l'API."""
    return os.environ.get('HARMONY_AUTH_ENABLED', '').strip().lower() not in ('false', '0')


def cors_origins() -> list:
    return [o.strip() for o in os.environ.get('CORS_ORIGINS', '').split(',') if o.strip()]


def bearer_token() -> str:
    header = request.headers.get('Authorization', '')
    return header[len('Bearer '):].strip() if header.startswith('Bearer ') else ''


def _is_websocket() -> bool:
    return request.headers.get('Upgrade', '').lower() == 'websocket'


# Posé par l'interface sur chaque requête. Un autre site ne peut pas l'ajouter
# sans l'accord de CORS : une requête qui le porte vient bien d'Harmony.
CSRF_HEADER = 'X-Harmony-Request'
SAFE_METHODS = ('GET', 'HEAD', 'OPTIONS')


def cookie_without_csrf_header() -> bool:
    """Requête qui modifie, authentifiée par le seul cookie, sans l'en-tête d'Harmony."""
    return (request.method not in SAFE_METHODS and not bearer_token()
            and bool(request.cookies.get(SESSION_COOKIE))
            and request.headers.get(CSRF_HEADER) != '1')


def request_token() -> str:
    """
    Token de la requête : en-tête Bearer (clés d'API, scripts), sinon cookie de
    session (l'interface, qui ne voit jamais le jeton).

    Le navigateur envoie le cookie de lui-même : pour une requête qui modifie,
    il n'est accepté qu'avec l'en-tête CSRF_HEADER.
    """
    token = bearer_token()
    if not token and not cookie_without_csrf_header():
        token = request.cookies.get(SESSION_COOKIE, '')
    return token


def secure_request() -> bool:
    return request.is_secure or request.headers.get('X-Forwarded-Proto') == 'https'


def set_session_cookie(response, token: str):
    response.set_cookie(
        SESSION_COOKIE, token,
        max_age=auth_mgr.TOKEN_TTL_HOURS * 3600,
        httponly=True, samesite='Strict', secure=secure_request(),
    )


def _websocket_origin_allowed() -> bool:
    """CORS ne s'applique pas aux WebSockets : vérifier l'origine nous-mêmes."""
    origin = request.headers.get('Origin')
    if origin is None:  # client hors navigateur
        return True
    return urlsplit(origin).netloc == request.host or origin in cors_origins()


def init_guard(app):
    if not auth_enabled():
        logger.warning('[auth] Authentification désactivée : API ouverte à tous')

    @app.before_request
    def _require_session():
        # Route inconnue (404, redirection) ou préflight CORS : rien à protéger
        if request.url_rule is None or request.method == 'OPTIONS':
            return None
        if not auth_enabled() or request.endpoint in PUBLIC_ENDPOINTS:
            return None

        if cookie_without_csrf_header():
            return jsonify({'error': 'Requête refusée : elle ne vient pas de l\'interface d\'Harmony'}), 403
        token = request_token()
        user = auth_mgr.verify_token(token) if token else None
        if not user:
            user = auth_mgr.verify_api_key(bearer_token())
        if not user:
            return jsonify({'error': 'Authentification requise'}), 401
        g.audit_user = user['username']  # même si l'action est refusée ensuite
        if _is_websocket() and not _websocket_origin_allowed():
            return jsonify({'error': 'Origine non autorisée'}), 403
        if 'api_key' in user and request.blueprint in KEY_FORBIDDEN:
            return jsonify({'error': "Accès refusé à une clé d'API"}), 403
        if not is_allowed(user['role'], request.endpoint, request.method,
                          request.url_rule.websocket):
            return jsonify({'error': 'Accès refusé : droits insuffisants'}), 403

        g.user = user
        return None
