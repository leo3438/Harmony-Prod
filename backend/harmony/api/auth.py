# -*- coding: utf-8 -*-
"""
Harmony — API Auth (utilisateurs Harmony).

POST   /api/auth/login           — connexion, retourne un token
POST   /api/auth/logout          — déconnexion (Bearer token)
GET    /api/auth/me              — utilisateur courant
POST   /api/auth/change-password — changer son propre mot de passe
GET    /api/auth/users           — liste les users (admin)
POST   /api/auth/users           — créer un user
DELETE /api/auth/users/<id>      — supprimer un user
POST   /api/auth/totp/setup      — génère un secret TOTP (retourne secret, qr_uri, qr_image_b64)
POST   /api/auth/totp/verify     — vérifie le code et active la 2FA
DELETE /api/auth/totp            — désactive la 2FA

L'accès est contrôlé pour toute l'API dans harmony/auth/guard.py.
HARMONY_AUTH_ENABLED=false désactive l'authentification.
"""

import logging
import functools
import math
from flask import Blueprint, jsonify, redirect, request
from harmony import db
from harmony.auth import manager as auth_mgr
from harmony.auth.guard import (
    SESSION_COOKIE, auth_enabled as _auth_enabled, bearer_token as _get_bearer_token,
    request_token, secure_request, set_session_cookie,
)
from harmony.auth.oidc_provider import (
    LOGIN_TTL, TICKET_TTL, SsoError, get_oidc_provider, parse_allowed, seal, unseal,
)
from harmony.auth.roles import ASSIGNABLE_ROLES, VIEWER
from harmony.auth.throttle import client_ip, throttle

logger = logging.getLogger('harmony.api.auth')
bp = Blueprint('auth', __name__, url_prefix='/api/auth')


def _current_user():
    """Retourne l'utilisateur de la session courante, ou None."""
    token = request_token()
    if not token:
        return None
    return auth_mgr.verify_token(token)


def require_auth(f):
    """Décorateur qui vérifie le token Bearer si l'authentification est active."""
    @functools.wraps(f)
    def decorated(*args, **kwargs):
        if not _auth_enabled():
            return f(*args, **kwargs)
        user = _current_user()
        if not user:
            return jsonify({'error': 'Authentification requise'}), 401
        return f(*args, **kwargs)
    return decorated


def _safe_user(user: dict) -> dict:
    """Champs publics d'un user (liste blanche : ni mot de passe, ni secret 2FA)."""
    public = {k: user.get(k) for k in ('id', 'username', 'role', 'client_id', 'created_at')}
    return {**public, 'has_totp': bool(user.get('totp_secret'))}


def _too_many(wait: int):
    minutes = math.ceil(wait / 60)
    response = jsonify({'error': f'Trop de tentatives. Réessayez dans {minutes} min.'})
    response.headers['Retry-After'] = str(wait)
    return response, 429


@bp.route('/login', methods=['POST'])
def login():
    body = request.get_json(silent=True) or {}
    username = (body.get('username') or '').strip()
    password = body.get('password') or ''

    if not username or not password:
        return jsonify({'error': 'username et password sont requis'}), 400

    ip = client_ip()
    if wait := throttle.start(ip, username):
        logger.warning('[auth] Trop de tentatives : %r depuis %s', username, ip)
        return _too_many(wait)

    # Vérification du mot de passe (authenticate crée la session si OK)
    user = db.get_harmony_user_by_username(username)
    if not user:
        return jsonify({'error': 'Identifiants invalides'}), 401

    # Vérifier le mot de passe sans créer de session encore
    from werkzeug.security import check_password_hash
    if not check_password_hash(user['password_hash'], password):
        return jsonify({'error': 'Identifiants invalides'}), 401

    # Si l'utilisateur a activé la 2FA, vérifier le code TOTP
    if auth_mgr.has_totp(user['id']):
        totp_code = (body.get('totp_code') or '').strip()
        if not totp_code:
            throttle.forgive(ip, username)  # le mot de passe était bon
            return jsonify({'error': 'Code TOTP requis', 'totp_required': True}), 401
        if not auth_mgr.verify_totp(user['id'], totp_code):
            return jsonify({'error': 'Code TOTP invalide', 'totp_required': True}), 401

    # Créer la session
    token = auth_mgr.authenticate(username, password)
    if not token:
        return jsonify({'error': 'Identifiants invalides'}), 401

    throttle.succeed(ip, username)
    logger.info(f'[auth] Login réussi: {username}')
    response = jsonify({
        'token': token,
        'user': _safe_user(user),
    })
    set_session_cookie(response, token)
    return response


@bp.route('/logout', methods=['POST'])
def logout():
    for token in {_get_bearer_token(), request.cookies.get(SESSION_COOKIE, '')}:
        if token:
            auth_mgr.logout(token)
    response = jsonify({'status': 'ok'})
    response.delete_cookie(SESSION_COOKIE)
    return response


@bp.route('/change-password', methods=['POST'])
def change_password():
    """Body : {current_password, new_password}. Ferme les autres sessions du compte."""
    user = _current_user()
    if not user:
        return jsonify({'error': 'Authentification requise'}), 401
    body = request.get_json(silent=True) or {}
    current, new = body.get('current_password'), body.get('new_password')
    if not isinstance(current, str) or not isinstance(new, str):
        return jsonify({'error': 'Mots de passe actuel et nouveau requis'}), 400
    # Une session volée ne doit pas permettre de deviner le mot de passe
    ip, name = client_ip(), user['username']
    if wait := throttle.start(ip, name):
        return _too_many(wait)
    try:
        token = auth_mgr.change_password(user, current, new)
        throttle.succeed(ip, name)
    except auth_mgr.WrongPassword as e:
        return jsonify({'error': str(e)}), 400
    except ValueError as e:
        throttle.forgive(ip, name)
        return jsonify({'error': str(e)}), 400
    logger.info('[auth] Mot de passe changé : %s', user['username'])
    response = jsonify({'token': token, 'user': _safe_user(user)})
    set_session_cookie(response, token)
    return response


@bp.route('/me', methods=['GET'])
def me():
    if not _auth_enabled():
        return jsonify({'auth_enabled': False, 'user': None})

    user = _current_user()
    if not user:
        return jsonify({'error': 'Non authentifié'}), 401
    return jsonify({'user': _safe_user(user)})


@bp.route('/users', methods=['GET'])
@require_auth
def list_users():
    users = db.load_harmony_users()
    return jsonify([_safe_user(u) for u in users])


@bp.route('/users', methods=['POST'])
@require_auth
def create_user():
    body = request.get_json(silent=True) or {}
    username = (body.get('username') or '').strip()
    password = body.get('password') or ''
    role = body.get('role') or VIEWER

    if not username or not password:
        return jsonify({'error': 'username et password sont requis'}), 400
    if role not in ASSIGNABLE_ROLES:
        return jsonify({'error': f'Rôle invalide, attendu : {", ".join(ASSIGNABLE_ROLES)}'}), 400

    # Vérifier si le username existe déjà
    existing = db.get_harmony_user_by_username(username)
    if existing:
        return jsonify({'error': f'Utilisateur "{username}" existe déjà'}), 409

    uid = auth_mgr.create_user(username, password, role)
    user = db.get_harmony_user(uid)
    logger.info(f'[auth] Utilisateur créé: {username} ({uid})')
    return jsonify(_safe_user(user)), 201


@bp.route('/users/<uid>', methods=['DELETE'])
@require_auth
def delete_user(uid):
    user = db.get_harmony_user(uid)
    if not user:
        return jsonify({'error': 'Utilisateur non trouvé'}), 404
    db.delete_harmony_user(uid)
    logger.info(f'[auth] Utilisateur supprimé: {user["username"]} ({uid})')
    return jsonify({'status': 'deleted'})


# ── Routes TOTP 2FA ───────────────────────────────────────────────────────────

@bp.route('/totp/setup', methods=['GET', 'POST'])
@require_auth
def totp_setup():
    """
    GET  : Génère un secret TOTP temporaire (sans sauvegarder) pour l'utilisateur courant.
           Retourne {secret, qr_uri, qr_image_b64, has_totp}
    POST : (legacy) Génère et sauvegarde le secret TOTP.
    """
    user = _current_user()
    if not user and _auth_enabled():
        return jsonify({'error': 'Non authentifié'}), 401
    if not user:
        return jsonify({'error': 'Authentification requise pour configurer le TOTP'}), 401

    try:
        import pyotp
        # Générer un secret temporaire (pas sauvegardé)
        secret = pyotp.random_base32()
        uri = pyotp.TOTP(secret).provisioning_uri(
            name=user['username'], issuer_name='Harmony'
        )

        # Image générée ici : l'URI contient le secret, ne pas la confier à un tiers
        import base64
        import qrcode
        from qrcode.image.svg import SvgPathImage
        svg = qrcode.make(uri, image_factory=SvgPathImage).to_string()
        qr_image_b64 = 'data:image/svg+xml;base64,' + base64.b64encode(svg).decode()

        return jsonify({
            'secret': secret,
            'qr_uri': uri,
            'qr_image_b64': qr_image_b64,
            'has_totp': auth_mgr.has_totp(user['id']),
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 503


@bp.route('/totp/confirm', methods=['POST'])
@require_auth
def totp_confirm():
    """
    Confirme et active la 2FA.
    Body : {secret: "BASE32SECRET", code: "123456"}
    Vérifie le code contre le secret fourni, si OK sauvegarde le secret.
    """
    user = _current_user()
    if not user and _auth_enabled():
        return jsonify({'error': 'Non authentifié'}), 401
    if not user:
        return jsonify({'error': 'Authentification requise'}), 401

    body = request.get_json(silent=True) or {}
    secret = (body.get('secret') or '').strip()
    code = (body.get('code') or '').strip()

    if not secret or not code:
        return jsonify({'success': False, 'error': 'secret et code sont requis'}), 400

    try:
        import pyotp
        totp = pyotp.TOTP(secret)
        if totp.verify(code, valid_window=1):
            db.save_totp_secret(user['id'], secret)
            logger.info(f'[auth] TOTP activé pour: {user["username"]}')
            return jsonify({'success': True})
        return jsonify({'success': False, 'error': 'Code invalide'}), 400
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 503


@bp.route('/totp/verify', methods=['POST'])
def totp_verify():
    """
    Vérifie un code TOTP contre le secret stocké en DB.
    Utilisé lors du login si 2FA activé.
    Body : {code: "123456"}
    Retourne {success: bool}
    """
    user = _current_user()
    if not user and _auth_enabled():
        return jsonify({'error': 'Non authentifié'}), 401
    if not user:
        return jsonify({'error': 'Authentification requise'}), 401

    body = request.get_json(silent=True) or {}
    code = (body.get('code') or '').strip()
    if not code:
        return jsonify({'success': False, 'error': 'code TOTP requis'}), 400

    success = auth_mgr.verify_totp(user['id'], code)
    if success:
        logger.info(f'[auth] TOTP vérifié pour: {user.get("username", "?")}')
    return jsonify({'success': success})


@bp.route('/totp/disable', methods=['DELETE'])
@require_auth
def totp_disable_new():
    """Désactive la 2FA pour l'utilisateur courant (route /totp/disable)."""
    user = _current_user()
    if not user and _auth_enabled():
        return jsonify({'error': 'Non authentifié'}), 401
    if not user:
        return jsonify({'error': 'Authentification requise'}), 401

    auth_mgr.disable_totp(user['id'])
    logger.info(f'[auth] TOTP désactivé pour: {user["username"]}')
    return jsonify({'success': True})


@bp.route('/totp', methods=['DELETE'])
@require_auth
def totp_disable():
    """Désactive la 2FA pour l'utilisateur courant (route /totp legacy)."""
    user = _current_user()
    if not user and _auth_enabled():
        return jsonify({'error': 'Non authentifié'}), 401
    if not user:
        return jsonify({'error': 'Authentification requise'}), 401

    auth_mgr.disable_totp(user['id'])
    logger.info(f'[auth] TOTP désactivé pour: {user["username"]}')
    return jsonify({'status': 'ok', 'message': '2FA désactivée'})


# ── Routes OIDC / SSO ─────────────────────────────────────────────────────────

OIDC_DISCOVERY_URLS = {
    'google':    'https://accounts.google.com/.well-known/openid-configuration',
    'keycloak':  'https://{host}/realms/{realm}/.well-known/openid-configuration',
    'authentik': 'https://{host}/application/o/{slug}/.well-known/openid-configuration',
}


@bp.route('/oidc/config', methods=['GET'])
@require_auth
def oidc_get_config():
    """Retourne la config OIDC (client_secret masqué)."""
    cfg = db.get_oidc_config()
    cfg_safe = dict(cfg)
    if cfg_safe.get('client_secret'):
        cfg_safe['client_secret'] = '***'
    cfg_safe['discovery_urls'] = OIDC_DISCOVERY_URLS
    return jsonify(cfg_safe)


@bp.route('/oidc/config', methods=['PUT'])
@require_auth
def oidc_save_config():
    """Sauvegarde la configuration OIDC."""
    body = request.get_json(silent=True) or {}
    # Récupérer la config existante pour ne pas écraser le secret si masqué
    existing = db.get_oidc_config()
    secret = body.get('client_secret', '')
    if secret == '***':
        secret = existing.get('client_secret', '')
    try:
        allowed = parse_allowed(body.get('allowed_emails') or '')
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    cfg = {
        'enabled': int(bool(body.get('enabled'))),
        'provider_name': body.get('provider_name', 'custom'),
        'client_id': body.get('client_id', ''),
        'client_secret': secret,
        'discovery_url': body.get('discovery_url', ''),
        'redirect_uri': body.get('redirect_uri', ''),
        'button_label': body.get('button_label', 'Se connecter avec SSO'),
        'allowed_emails': '\n'.join(allowed),
    }
    if cfg['enabled']:
        if not all(cfg[k] for k in ('client_id', 'client_secret', 'discovery_url', 'redirect_uri')):
            return jsonify({'error': 'Pour activer le SSO : Client ID, Client Secret, '
                                     'Discovery URL et Redirect URI sont requis'}), 400
        if not allowed:
            return jsonify({'error': 'Pour activer le SSO, autoriser au moins une adresse'}), 400
    db.save_oidc_config(cfg)
    cfg_safe = dict(cfg)
    if cfg_safe.get('client_secret'):
        cfg_safe['client_secret'] = '***'
    return jsonify(cfg_safe)


@bp.route('/oidc/test', methods=['POST'])
@require_auth
def oidc_test():
    """Teste la connexion OIDC (fetcher .well-known)."""
    body = request.get_json(silent=True) or {}
    discovery_url = body.get('discovery_url', db.get_oidc_config().get('discovery_url', ''))
    if not discovery_url:
        return jsonify({'success': False, 'error': 'discovery_url requis'}), 400
    try:
        import requests as _req
        r = _req.get(discovery_url, timeout=5)
        data = r.json()
        return jsonify({
            'success': True,
            'issuer': data.get('issuer', ''),
            'authorization_endpoint': data.get('authorization_endpoint', ''),
        })
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 503


LOGIN_COOKIE, TICKET_COOKIE = 'harmony_sso_login', 'harmony_sso_ticket'
SSO_PATH = '/api/auth/oidc'


def _sso_cookie(response, name: str, value: str, ttl: int, samesite: str):
    response.set_cookie(name, value, max_age=ttl, path=SSO_PATH, httponly=True,
                        samesite=samesite, secure=secure_request())


def _sso_failed(error: SsoError):
    logger.warning('[sso] connexion refusée : %s (%s)', error.code, error)
    response = redirect(f'/login#sso_error={error.code}')
    response.delete_cookie(LOGIN_COOKIE, path=SSO_PATH)
    return response


@bp.route('/oidc/status', methods=['GET'])
def oidc_status():
    """Ce que la page de connexion doit savoir, sans être connectée."""
    cfg = db.get_oidc_config()
    return jsonify({'enabled': get_oidc_provider().is_enabled(), 'button_label': cfg['button_label']})


@bp.route('/oidc/authorize', methods=['GET'])
def oidc_authorize():
    """Envoie le navigateur chez le fournisseur."""
    try:
        provider = get_oidc_provider()
        if not provider.is_enabled():
            raise SsoError('unavailable', 'non configuré')
        url, cookie = provider.start_login()
    except SsoError as e:
        return _sso_failed(e)
    response = redirect(url)
    # Lax : le retour vient d'un autre site
    _sso_cookie(response, LOGIN_COOKIE, cookie, LOGIN_TTL, 'Lax')
    return response


@bp.route('/oidc/callback', methods=['GET'])
def oidc_callback():
    """Retour du fournisseur. Un cookie, et non l'adresse, permet d'obtenir la session."""
    try:
        provider = get_oidc_provider()
        if not provider.is_enabled():
            raise SsoError('unavailable', 'non configuré')
        user = provider.finish_login(request.args, request.cookies.get(LOGIN_COOKIE, ''))
    except SsoError as e:
        return _sso_failed(e)
    response = redirect('/login#sso=ok')
    response.delete_cookie(LOGIN_COOKIE, path=SSO_PATH)
    _sso_cookie(response, TICKET_COOKIE, seal('ticket', {'user': user['id']}, TICKET_TTL),
                TICKET_TTL, 'Strict')
    return response


@bp.route('/oidc/session', methods=['POST'])
def oidc_session():
    """Échange le cookie posé au retour du fournisseur contre une session."""
    ticket = unseal('ticket', request.cookies.get(TICKET_COOKIE, ''))
    user = db.get_harmony_user(ticket['user']) if ticket else None
    if not user:
        return jsonify({'error': 'Connexion SSO expirée, recommencez'}), 401
    token = auth_mgr.open_session(user['id'])
    logger.info('[sso] Login réussi : %r', user['username'])
    response = jsonify({'token': token, 'user': _safe_user(user)})
    set_session_cookie(response, token)
    response.delete_cookie(TICKET_COOKIE, path=SSO_PATH)
    return response
