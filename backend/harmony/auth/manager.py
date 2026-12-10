# -*- coding: utf-8 -*-
"""
Harmony — Gestion des utilisateurs Harmony.

Distinct des utilisateurs PVE : ces comptes servent à authentifier
l'accès au dashboard Harmony lui-même.
"""

import secrets
import uuid
from datetime import datetime, timedelta, timezone

from werkzeug.security import generate_password_hash, check_password_hash
from harmony import db
from harmony.auth.ldap_provider import ldap_provider
from harmony.settings import password_problem

try:
    import pyotp
    _PYOTP_AVAILABLE = True
except ImportError:
    _PYOTP_AVAILABLE = False

TOKEN_TTL_HOURS = 24


class WrongPassword(ValueError):
    pass


def create_user(username: str, password: str, role: str = 'admin') -> str:
    """Crée un utilisateur Harmony. Retourne l'UUID créé."""
    uid = str(uuid.uuid4())
    db.save_harmony_user(uid, username, generate_password_hash(password), role)
    return uid


def authenticate(username: str, password: str):
    """
    Retourne un token de session si les credentials sont valides, sinon None.
    Tente d'abord l'authentification locale, puis LDAP si activé.
    """
    # Authentification locale
    user = db.get_harmony_user_by_username(username)
    if user and check_password_hash(user['password_hash'], password):
        return open_session(user['id'])

    # Fallback LDAP si activé
    if ldap_provider.is_enabled():
        ldap_user = ldap_provider.authenticate(username, password)
        if ldap_user:
            # Créer une session éphémère pour l'utilisateur LDAP
            # (pas de stockage permanent en base — ID basé sur le DN LDAP)
            # Utiliser l'ID LDAP comme user_id de session
            return open_session(ldap_user['id'])

    return None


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


def logout(token: str):
    """Invalide un token de session."""
    db.delete_harmony_session(token)


# ── 2FA TOTP ──────────────────────────────────────────────────────────────────

def generate_totp_secret(user_id: str) -> str:
    """
    Génère un nouveau secret TOTP pour l'utilisateur, le sauvegarde en base
    et retourne le secret en clair (pour générer le QR code côté client).
    Lève RuntimeError si pyotp n'est pas installé.
    """
    if not _PYOTP_AVAILABLE:
        raise RuntimeError('pyotp non installé — pip install pyotp')
    secret = pyotp.random_base32()
    db.save_totp_secret(user_id, secret)
    return secret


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
    return totp.verify(code, valid_window=1)


def get_totp_uri(user_id: str, username: str) -> str:
    """
    Retourne l'URI otpauth:// pour générer un QR code compatible
    Google Authenticator / Authy etc.
    Lève RuntimeError si pyotp n'est pas installé ou secret non configuré.
    """
    if not _PYOTP_AVAILABLE:
        raise RuntimeError('pyotp non installé — pip install pyotp')
    secret = db.get_totp_secret(user_id)
    if not secret:
        raise ValueError(f'Aucun secret TOTP configuré pour user {user_id}')
    totp = pyotp.TOTP(secret)
    return totp.provisioning_uri(name=username, issuer_name='Harmony')


def disable_totp(user_id: str) -> None:
    """Supprime le secret TOTP de l'utilisateur (désactive la 2FA)."""
    db.save_totp_secret(user_id, None)


def has_totp(user_id: str) -> bool:
    """Retourne True si l'utilisateur a un secret TOTP configuré."""
    return bool(db.get_totp_secret(user_id))
