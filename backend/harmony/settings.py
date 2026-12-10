# -*- coding: utf-8 -*-
"""
Harmony — vérification de la configuration au démarrage.

Hors développement (HARMONY_DEV=true), Harmony refuse de démarrer avec une clé
ou un mot de passe par défaut : ils sont publics, donc sans valeur.
"""

import os

MIN_KEY_LENGTH = 32
MIN_PASSWORD_LENGTH = 12
DEFAULT_PASSWORDS = ('harmony', 'armony', 'armonyprox', 'admin', 'changeme', 'password')

# Conservée telle quelle : elle protège les bases de développement existantes.
DEV_KEY = 'armony-default-key-change-me-please'


class ConfigError(SystemExit):
    """Arrête le démarrage avec un message lisible, sans trace Python."""

    def __init__(self, message: str):
        super().__init__(f'[Harmony] Démarrage refusé. {message}')


def is_dev() -> bool:
    return os.environ.get('HARMONY_DEV', '').strip().lower() in ('1', 'true')


def _key_is_safe(key: str) -> bool:
    return (len(key) >= MIN_KEY_LENGTH and key != DEV_KEY
            and not key.startswith('change-me'))


def secret_key() -> str:
    key = os.environ.get('HARMONY_SECRET_KEY', '')
    if is_dev():
        return key or DEV_KEY
    if not _key_is_safe(key):
        raise ConfigError(
            f'HARMONY_SECRET_KEY est absente, par défaut, ou trop courte '
            f'({MIN_KEY_LENGTH} caractères minimum).\n'
            'En générer une : python manage.py generate-key\n'
            'En local, HARMONY_DEV=true lève ce contrôle.')
    return key


def password_problem(password: str) -> str:
    """Raison de refuser ce mot de passe, ou '' s'il convient."""
    if password.lower() in DEFAULT_PASSWORDS:
        return 'mot de passe par défaut'
    if len(password) < MIN_PASSWORD_LENGTH:
        return f'{MIN_PASSWORD_LENGTH} caractères minimum'
    return ''


def initial_admin_password() -> str:
    password = os.environ.get('HARMONY_ADMIN_PASSWORD', '')
    if is_dev():
        return password or 'harmony'
    problem = password_problem(password) if password else 'absent'
    if problem:
        raise ConfigError(
            f'HARMONY_ADMIN_PASSWORD est requis pour créer le premier compte ({problem}).')
    return password


def check_admin_passwords(users: list):
    """Refuse les comptes admin qui gardent un mot de passe par défaut."""
    if is_dev():
        return
    from werkzeug.security import check_password_hash
    for user in users:
        if user['role'] == 'admin' and any(
                check_password_hash(user['password_hash'], p) for p in DEFAULT_PASSWORDS):
            raise ConfigError(
                f'Le compte admin "{user["username"]}" a un mot de passe par défaut.\n'
                f'Le changer : python manage.py set-password {user["username"]}')
