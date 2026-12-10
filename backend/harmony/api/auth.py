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
from flask import Blueprint, jsonify, request
from harmony import db
from harmony.auth import manager as auth_mgr
from harmony.auth.guard import (
    SESSION_COOKIE, auth_enabled as _auth_enabled, bearer_token as _get_bearer_token,
    request_token, set_session_cookie,
)
from harmony.auth.roles import ASSIGNABLE_ROLES, VIEWER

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


@bp.route('/login', methods=['POST'])
def login():
    body = request.get_json(silent=True) or {}
    username = (body.get('username') or '').strip()
    password = body.get('password') or ''

    if not username or not password:
        return jsonify({'error': 'username et password sont requis'}), 400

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
            return jsonify({'error': 'Code TOTP requis', 'totp_required': True}), 401
        if not auth_mgr.verify_totp(user['id'], totp_code):
            return jsonify({'error': 'Code TOTP invalide', 'totp_required': True}), 401

    # Créer la session
    token = auth_mgr.authenticate(username, password)
    if not token:
        return jsonify({'error': 'Identifiants invalides'}), 401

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
    try:
        token = auth_mgr.change_password(user, current, new)
    except ValueError as e:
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
    'github':    'https://token.actions.githubusercontent.com/.well-known/openid-configuration',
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
    cfg = {
        'enabled': int(body.get('enabled', 0)),
        'provider_name': body.get('provider_name', 'custom'),
        'client_id': body.get('client_id', ''),
        'client_secret': secret,
        'discovery_url': body.get('discovery_url', ''),
        'redirect_uri': body.get('redirect_uri', ''),
        'button_label': body.get('button_label', 'Se connecter avec SSO'),
    }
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


@bp.route('/oidc/authorize', methods=['GET'])
def oidc_authorize():
    """Retourne l'URL d'autorisation OIDC pour redirection frontend."""
    import secrets as _sec
    from harmony.auth.oidc_provider import get_oidc_provider
    provider = get_oidc_provider()
    if not provider.is_enabled():
        return jsonify({'error': 'OIDC non configuré'}), 503
    state = _sec.token_urlsafe(16)
    try:
        auth_url = provider.get_auth_url(state)
        return jsonify({'auth_url': auth_url, 'state': state})
    except Exception as e:
        return jsonify({'error': str(e)}), 503


@bp.route('/oidc/callback', methods=['GET'])
def oidc_callback():
    """Callback OIDC : échange le code et crée une session."""
    from harmony.auth.oidc_provider import get_oidc_provider
    from flask import redirect
    code = request.args.get('code', '')
    if not code:
        return redirect('/#oidc_error=missing_code')
    provider = get_oidc_provider()
    if not provider.is_enabled():
        return redirect('/#oidc_error=not_configured')
    try:
        user_info = provider.exchange_code(code)
        if not user_info:
            return redirect('/#oidc_error=exchange_failed')
        # Créer ou retrouver l'utilisateur local
        username = user_info.get('username', '')
        existing = db.get_harmony_user_by_username(username)
        if not existing:
            import uuid
            from werkzeug.security import generate_password_hash
            uid = str(uuid.uuid4())
            db.save_harmony_user(uid, username, generate_password_hash(str(uuid.uuid4())), 'admin')
            user = db.get_harmony_user(uid)
        else:
            user = existing
        # Créer une session manuellement
        import secrets as _sec2
        from datetime import datetime as _dt2, timedelta as _td2, timezone as _tz2
        token = _sec2.token_urlsafe(32)
        expires = (_dt2.now(_tz2.utc) + _td2(hours=24)).isoformat()
        db.save_harmony_session(token, user['id'], expires)
        logger.info(f'[oidc] Login réussi: {username}')
        return redirect(f'/#oidc_token={token}')
    except Exception as e:
        logger.warning(f'[oidc] callback error: {e}')
        return redirect(f'/#oidc_error={str(e)}')
