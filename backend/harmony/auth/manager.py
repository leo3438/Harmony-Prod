# -*- coding: utf-8 -*-
"""
Harmony — Gestion des utilisateurs Harmony.

Distinct des utilisateurs PVE : ces comptes servent à authentifier
l'accès au dashboard Harmony lui-même.
"""

import hashlib
import logging
import secrets
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone

from werkzeug.security import generate_password_hash, check_password_hash
from harmony import db
from harmony.auth import ldap_provider
from harmony.auth.roles import VIEWER
from harmony.settings import password_problem

logger = logging.getLogger('harmony.auth')

try:
    import pyotp
    _PYOTP_AVAILABLE = True
except ImportError:
    _PYOTP_AVAILABLE = False

TOKEN_TTL_HOURS = 24
API_KEY_PREFIX = 'harmony_'


class WrongPassword(ValueError):
    pass


def create_user(username: str, password: str, role: str = 'admin') -> str:
    """Crée un utilisateur Harmony. Retourne l'UUID créé."""
    uid = str(uuid.uuid4())
    db.save_harmony_user(uid, username, generate_password_hash(password), role)
    return uid


def check_password(user: dict, password: str) -> bool:
    """Vérifie le mot de passe d'un compte existant. LdapUnavailable si l'annuaire est en panne."""
    if user['id'] in db.ldap_user_ids():
        person = _ask_ldap(user['username'], password)
        return bool(person and person['id'] == user['id'])
    return check_password_hash(user['password_hash'], password)


def _ask_ldap(username: str, password: str):
    """Compte relié à cette personne de l'annuaire, créé en lecture seule la première fois."""
    if not ldap_provider.is_enabled():
        return None
    subject = ldap_provider.authenticate(username, password)
    if not subject:
        return None
    user = db.get_sso_user(db.LDAP, subject)
    if user:
        return user
    name = username.lower()
    if any(u['username'].lower() == name for u in db.load_harmony_users()):
        logger.warning('[ldap] %r refusé : un compte porte déjà ce nom', name)
        return None
    uid = create_user(name, secrets.token_urlsafe(32), VIEWER)
    db.link_sso_user(db.LDAP, subject, uid)
    logger.info('[ldap] compte créé en lecture seule : %r', name)
    return db.get_harmony_user(uid)


_DUMMY_HASH = generate_password_hash(secrets.token_urlsafe(16))


def find_user(username: str, password: str):
    """
    Compte correspondant à ces identifiants, sinon None. Un compte local passe
    avant l'annuaire. LdapUnavailable si celui-ci est en panne.
    """
    user = db.get_harmony_user_by_username(username)
    if user and user['id'] not in db.ldap_user_ids():
        return user if check_password_hash(user['password_hash'], password) else None
    found = _ask_ldap(username, password)
    if not found and not user:
        # Même durée qu'un mauvais mot de passe : le temps de réponse ne dit pas si le compte existe
        check_password_hash(_DUMMY_HASH, password)
    return found


def authenticate(username: str, password: str):
    """Token de session si les identifiants sont bons (hors 2FA), sinon None."""
    user = find_user(username, password)
    return open_session(user['id']) if user else None


def open_session(user_id: str) -> str:
    """Crée une session et retourne son token."""
    token = secrets.token_urlsafe(32)
    expires = (datetime.now(timezone.utc) + timedelta(hours=TOKEN_TTL_HOURS)).isoformat()
    db.save_harmony_session(token, user_id, expires)
    return token


def change_password(user: dict, current: str, new: str) -> str:
    """
    Change le mot de passe, ferme toutes les sessions du compte et en ouvre une
    neuve, dont le token est retourné. ValueError si c'est refusé.
    """
    if user['id'] in db.sso_user_ids():
        raise ValueError("Ce compte n'a pas de mot de passe dans Harmony")
    if not check_password_hash(user['password_hash'], current):
        raise WrongPassword('Mot de passe actuel incorrect')
    if problem := password_problem(new):
        raise ValueError(f'Nouveau mot de passe refusé : {problem}')
    if new == current:
        raise ValueError("Le nouveau mot de passe est identique à l'ancien")
    db.set_user_password(user['id'], generate_password_hash(new))
    return open_session(user['id'])


def verify_token(token: str):
    """Retourne le user si le token est valide et non expiré, sinon None."""
    session = db.get_harmony_session(token)
    if not session:
        return None
    try:
        expires = datetime.fromisoformat(session['expires_at']).replace(tzinfo=timezone.utc)
    except Exception:
        db.delete_harmony_session(token)
        return None
    if datetime.now(timezone.utc) > expires:
        db.delete_harmony_session(token)
        return None
    return db.get_harmony_user(session['user_id'])


def verify_api_key(secret: str):
    """Le « compte » d'une clé d'API valable, sinon None."""
    if not secret.startswith(API_KEY_PREFIX):
        return None
    key = db.use_api_key(hashlib.sha256(secret.encode()).hexdigest())
    return key and {'id': None, 'username': f'clé {key["name"]}', 'role': key['role'], 'api_key': key['id']}


def logout(token: str):
    """Invalide un token de session."""
    db.delete_harmony_session(token)


# ── 2FA TOTP ──────────────────────────────────────────────────────────────────

_last_totp_step: dict = {}
_totp_lock = threading.Lock()


def verify_totp(user_id: str, code: str) -> bool:
    """
    Vérifie un code TOTP 6 chiffres pour l'utilisateur.
    Retourne True si le code est valide, False sinon.
    Retourne False si 2FA non configuré ou pyotp absent.
    """
    if not _PYOTP_AVAILABLE:
        return False
    secret = db.get_totp_secret(user_id)
    if not secret:
        return False
    totp = pyotp.TOTP(secret)
    now = time.time()
    for drift in (-1, 0, 1):  # horloge du téléphone un peu en avance ou en retard
        moment = now + drift * totp.interval
        if secrets.compare_digest(totp.at(moment), str(code)):
            step = int(moment // totp.interval)
            with _totp_lock:
                # Un code ne sert qu'une fois : vu ou intercepté, il ne rouvre pas de session
                if step <= _last_totp_step.get(user_id, -1):
                    return False
                _last_totp_step[user_id] = step
            return True
    return False


def disable_totp(user_id: str) -> None:
    """Supprime le secret TOTP de l'utilisateur (désactive la 2FA)."""
    db.save_totp_secret(user_id, None)


def has_totp(user_id: str) -> bool:
    """Retourne True si l'utilisateur a un secret TOTP configuré."""
    return bool(db.get_totp_secret(user_id))
