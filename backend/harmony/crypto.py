# -*- coding: utf-8 -*-
"""
Harmony — chiffrement des identifiants stockés en base.

La clé vient de HARMONY_SECRET_KEY. Pour en changer, mettre l'ancienne dans
HARMONY_OLD_SECRET_KEY : les identifiants sont rechiffrés au démarrage.
"""

import base64
import hashlib
import os

from cryptography.fernet import Fernet, InvalidToken

from harmony.settings import ConfigError, secret_key

# Clés que les versions précédentes utilisaient par défaut. Elles sont publiques :
# elles ne servent plus qu'à relire les anciennes bases. Ne pas les renommer.
_LEGACY_DEFAULT = base64.urlsafe_b64encode(
    hashlib.sha256(b'armony-dev-key-not-for-production').digest()).decode()
_LEGACY_KEYS = (
    _LEGACY_DEFAULT,
    'armony-default-key-change-me-please',
    'change-me-in-production',
    'change-me-in-production-use-openssl-rand-hex-32',
)

_ENCRYPTED_COLUMNS = (('clusters', 'credentials'), ('credentials', 'secret'))


def _fernet(secret: str) -> Fernet:
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(secret.encode()).digest()))


def _legacy_fernet(secret: str) -> Fernet:
    """Ancien format des clusters : clé tronquée à 32 octets."""
    return Fernet(base64.urlsafe_b64encode(secret.encode()[:32].ljust(32, b'\x00')))


def encrypt(text: str) -> str:
    return _fernet(secret_key()).encrypt(text.encode()).decode()


def decrypt(blob: str) -> str:
    return _fernet(secret_key()).decrypt(blob.encode()).decode()


def _try_decrypt(fernet: Fernet, blob: str):
    try:
        return fernet.decrypt(blob.encode()).decode()
    except (InvalidToken, ValueError):
        return None


def _decrypt_legacy(blob: str):
    previous = os.environ.get('HARMONY_OLD_SECRET_KEY', '')
    for secret in filter(None, (secret_key(), previous, *_LEGACY_KEYS)):
        for fernet in (_fernet(secret), _legacy_fernet(secret)):
            text = _try_decrypt(fernet, blob)
            if text is not None:
                return text
    return None


def reencrypt_database(conn) -> int:
    """
    Rechiffre avec la clé actuelle ce qui l'était avec une ancienne.

    Refuse de continuer si un identifiant est illisible : il serait sinon pris
    pour vide, et pourrait être écrasé. Rien n'est écrit dans ce cas.
    """
    updates, unreadable = [], []
    for table, column in _ENCRYPTED_COLUMNS:
        for row in conn.execute(f'SELECT id, name, {column} AS blob FROM {table}').fetchall():
            if _try_decrypt(_fernet(secret_key()), row['blob']) is not None:
                continue
            text = _decrypt_legacy(row['blob'])
            if text is None:
                unreadable.append(f'{row["name"]} ({table})')
            else:
                updates.append((table, column, encrypt(text), row['id']))

    if unreadable:
        raise ConfigError(
            'Identifiants illisibles avec HARMONY_SECRET_KEY : ' + ', '.join(unreadable) + '.\n'
            'Si la clé a changé, mettre la précédente dans HARMONY_OLD_SECRET_KEY.')

    for table, column, blob, row_id in updates:
        conn.execute(f'UPDATE {table} SET {column}=? WHERE id=?', (blob, row_id))
    conn.commit()
    if updates:
        # Sans cela, les anciennes valeurs restent lisibles dans le fichier
        conn.execute('VACUUM')
    return len(updates)
