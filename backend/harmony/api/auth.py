# -*- coding: utf-8 -*-
"""
Harmony — API Auth (utilisateurs Harmony).

POST   /api/auth/login           — connexion, retourne un token
POST   /api/auth/logout          — déconnexion (Bearer token)
GET    /api/auth/me              — utilisateur courant
POST   /api/auth/change-password — changer son propre mot de passe
GET    /api/auth/users           — liste les users (admin)
POST   /api/auth/users           — créer un user
PATCH  /api/auth/users/<id>      — changer le rôle
POST   /api/auth/users/<id>/password — donner un nouveau mot de passe
DELETE /api/auth/users/<id>/totp — couper la 2FA (téléphone perdu)
DELETE /api/auth/users/<id>      — supprimer un user
POST   /api/auth/totp/setup      — génère un secret TOTP (retourne secret, qr_uri, qr_image_b64)
POST   /api/auth/totp/confirm    — vérifie le mot de passe et le code, active la 2FA
POST   /api/auth/totp/disable    — désactive la 2FA (mot de passe requis)

L'accès est contrôlé pour toute l'API dans harmony/auth/guard.py.
HARMONY_AUTH_ENABLED=false désactive l'authentification.
"""

import logging
import functools
import math
import re
from flask import Blueprint, g, jsonify, redirect, request
from harmony import db
from harmony.auth import manager as auth_mgr
from harmony.auth.guard import (
    SESSION_COOKIE, auth_enabled as _auth_enabled, bearer_token as _get_bearer_token,
    request_token, secure_request, set_session_cookie,
)
from harmony.auth.oidc_provider import (
    LOGIN_TTL, TICKET_TTL, SsoError, get_oidc_provider, parse_allowed, seal, unseal,
)
from harmony.auth.roles import ASSIGNABLE_ROLES, CLIENT, VIEWER
from harmony.auth.ldap_provider import LdapUnavailable
from harmony.auth.throttle import client_ip, throttle
from harmony.settings import password_problem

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
    public.update(email=user.get('email') or '', display_name=user.get('display_name') or '')
    return {**public, 'has_totp': bool(user.get('totp_secret'))}


LDAP_DOWN = "L'annuaire LDAP ne répond pas ou est mal réglé"


def _too_many(wait: int):
    minutes = math.ceil(wait / 60)
    response = jsonify({'error': f'Trop de tentatives. Réessayez dans {minutes} min.'})
    response.headers['Retry-After'] = str(wait)
    return response, 429


@bp.route('/login', methods=['POST'])
def login():
    body = request.get_json(silent=True) or {}
    username, password = body.get('username'), body.get('password')
    if not isinstance(username, str) or not isinstance(password, str) \
            or not (username := username.strip()) or not password:
        return jsonify({'error': 'username et password sont requis'}), 400

    ip = client_ip()
    if wait := throttle.start(ip, username):
        logger.warning('[auth] Trop de tentatives : %r depuis %s', username, ip)
        return _too_many(wait)

    try:
        user = auth_mgr.find_user(username, password)
    except LdapUnavailable:
        throttle.forgive(ip, username)
        return jsonify({'error': LDAP_DOWN}), 503
    if not user:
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
    token = auth_mgr.open_session(user['id'])
    throttle.succeed(ip, username)
    g.audit_user = user['username']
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
            if user := auth_mgr.verify_token(token):
                g.audit_user = user['username']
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
    return jsonify({'user': {**_safe_user(user), 'external': user['id'] in db.sso_user_ids()}})


USERNAME_RE = re.compile(r'^[A-Za-z0-9][A-Za-z0-9._@-]{0,63}$')
EMAIL_RE = re.compile(r'^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$')


@bp.route('/me', methods=['PATCH'])
def update_me():
    """Body : {username?, display_name?, email?}. Le nom d'un compte SSO ou LDAP vient de l'annuaire."""
    user = _current_user()
    if not user:
        return jsonify({'error': 'Authentification requise'}), 401
    body = request.get_json(silent=True) or {}
    fields = {k: body.get(k, user.get(k) or '') for k in ('username', 'display_name', 'email')}
    if not all(isinstance(v, str) for v in fields.values()):
        return jsonify({'error': 'Les champs doivent être du texte'}), 400
    username, display_name, email = (v.strip() for v in fields.values())
    if username != user['username']:
        if user['id'] in db.sso_user_ids():
            return jsonify({'error': "Le nom de ce compte vient de l'annuaire, il ne se change pas ici"}), 400
        if not USERNAME_RE.match(username):
            return jsonify({'error': "Nom de compte refusé : 1 à 64 caractères, lettres, chiffres, . _ @ ou -"}), 400
    if len(display_name) > 80:
        return jsonify({'error': 'Nom affiché trop long (80 caractères au plus)'}), 400
    if email and not EMAIL_RE.match(email):
        return jsonify({'error': 'Adresse e-mail invalide'}), 400
    try:
        db.update_user_profile(user['id'], username, display_name, email)
    except db.NameTaken:
        return jsonify({'error': f'Le nom « {username} » est déjà pris'}), 409
    if username != user['username']:
        logger.info('[auth] Compte renommé : %s -> %s', user['username'], username)
    fresh = db.get_harmony_user(user['id'])
    return jsonify({'user': {**_safe_user(fresh), 'external': user['id'] in db.sso_user_ids()}})


@bp.route('/users', methods=['GET'])
@require_auth
def list_users():
    users = db.load_harmony_users()
    sso, ldap = db.sso_user_ids(), db.ldap_user_ids()
    return jsonify([{**_safe_user(u), 'sso': u['id'] in sso, 'ldap': u['id'] in ldap} for u in users])


@bp.route('/users', methods=['POST'])
@require_auth
def create_user():
    body = request.get_json(silent=True) or {}
    username, password = body.get('username') or '', body.get('password') or ''
    if not isinstance(username, str) or not isinstance(password, str):
        return jsonify({'error': 'username et password doivent être du texte'}), 400
    username = username.strip()
    role = body.get('role') or VIEWER

    if not username or not password:
        return jsonify({'error': 'username et password sont requis'}), 400
    if role not in ASSIGNABLE_ROLES:
        return jsonify({'error': f'Rôle invalide, attendu : {", ".join(ASSIGNABLE_ROLES)}'}), 400

    if problem := password_problem(password):
        return jsonify({'error': f'Mot de passe refusé : {problem}'}), 400

    # Vérifier si le username existe déjà
    existing = db.get_harmony_user_by_username(username)
    if existing:
        return jsonify({'error': f'Utilisateur "{username}" existe déjà'}), 409

    uid = auth_mgr.create_user(username, password, role)
    user = db.get_harmony_user(uid)
    logger.info(f'[auth] Utilisateur créé: {username} ({uid})')
    return jsonify(_safe_user(user)), 201


def _other_account(f):
    """
    Passe le compte visé à la route. Le sien est refusé : on pourrait s'enfermer
    dehors, et une session volée contournerait le mot de passe demandé ailleurs.
    """
    @functools.wraps(f)
    def decorated(uid):
        user = db.get_harmony_user(uid)
        if not user:
            return jsonify({'error': 'Utilisateur non trouvé'}), 404
        me = _current_user()
        if me and me['id'] == uid:
            return jsonify({'error': 'Impossible sur votre propre compte'}), 400
        try:
            return f(user)
        except db.LastAdmin:
            return jsonify({'error': 'Il doit rester au moins un admin avec un mot de passe'}), 409
    return decorated


@bp.route('/users/<uid>', methods=['DELETE'])
@require_auth
@_other_account
def delete_user(user):
    db.remove_user(user['id'])
    logger.info('[auth] Utilisateur supprimé : %r', user['username'])
    return jsonify({'status': 'deleted'})


@bp.route('/users/<uid>', methods=['PATCH'])
@require_auth
@_other_account
def set_role(user):
    """Body : {role}. Ferme les sessions du compte."""
    role = (request.get_json(silent=True) or {}).get('role')
    if role not in ASSIGNABLE_ROLES:
        return jsonify({'error': f'Rôle invalide, attendu : {", ".join(ASSIGNABLE_ROLES)}'}), 400
    if user['role'] == CLIENT:
        return jsonify({'error': 'Un compte client se gère depuis la fiche du client'}), 400
    db.set_user_role(user['id'], role)
    logger.info('[auth] %r devient %s', user['username'], role)
    return jsonify(_safe_user({**user, 'role': role}))


@bp.route('/users/<uid>/password', methods=['POST'])
@require_auth
@_other_account
def reset_password(user):
    """Body : {password}. Ferme les sessions du compte."""
    password = (request.get_json(silent=True) or {}).get('password')
    if not isinstance(password, str):
        return jsonify({'error': 'Mot de passe requis'}), 400
    if problem := password_problem(password):
        return jsonify({'error': f'Mot de passe refusé : {problem}'}), 400
    if user['id'] in db.sso_user_ids():
        return jsonify({'error': 'Ce compte se connecte par SSO ou LDAP'}), 400
    from werkzeug.security import generate_password_hash
    db.set_user_password(user['id'], generate_password_hash(password))
    logger.info('[auth] Mot de passe remplacé : %r', user['username'])
    return jsonify({'status': 'ok'})


@bp.route('/users/<uid>/totp', methods=['DELETE'])
@require_auth
@_other_account
def reset_totp(user):
    """Pour quelqu'un qui a perdu son téléphone."""
    auth_mgr.disable_totp(user['id'])
    logger.info('[auth] 2FA coupée par un admin : %r', user['username'])
    return jsonify({'status': 'ok'})


# ── Routes TOTP 2FA ───────────────────────────────────────────────────────────

def _password_refused(user: dict, password):
    """Réponse d'erreur si ce n'est pas le mot de passe du compte, sinon None."""
    ip, name = client_ip(), user['username']
    if wait := throttle.start(ip, name):
        return _too_many(wait)
    try:
        good = isinstance(password, str) and auth_mgr.check_password(user, password)
    except LdapUnavailable:
        throttle.forgive(ip, name)
        return jsonify({'error': LDAP_DOWN}), 503
    if not good:
        return jsonify({'error': 'Mot de passe incorrect'}), 400
    throttle.succeed(ip, name)
    return None


@bp.route('/totp/setup', methods=['GET'])
@require_auth
def totp_setup():
    """
    Génère un secret TOTP, sans l'enregistrer, pour l'utilisateur courant.
    Retourne {secret, qr_uri, qr_image_b64, has_totp}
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
    Body : {secret: "BASE32SECRET", code: "123456", password: "..."}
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
    # Une session volée ne doit pas pouvoir enfermer dehors le propriétaire du compte
    if refused := _password_refused(user, body.get('password')):
        return refused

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


@bp.route('/totp/disable', methods=['POST'])
@require_auth
def totp_disable():
    """Désactive la 2FA de l'utilisateur courant. Body : {password}"""
    user = _current_user()
    if not user:
        return jsonify({'error': 'Authentification requise'}), 401
    body = request.get_json(silent=True) or {}
    if refused := _password_refused(user, body.get('password')):
        return refused
    auth_mgr.disable_totp(user['id'])
    logger.info(f'[auth] TOTP désactivé pour: {user["username"]}')
    return jsonify({'success': True})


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
    g.audit_user = user['username']
    logger.info('[sso] Login réussi : %r', user['username'])
    response = jsonify({'token': token, 'user': _safe_user(user)})
    set_session_cookie(response, token)
    response.delete_cookie(TICKET_COOKIE, path=SSO_PATH)
    return response
