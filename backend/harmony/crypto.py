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

# Colonnes facultatives, autrefois en clair : le préfixe distingue une valeur
# chiffrée d'une ancienne valeur en clair. Les écrire avec `seal`.
SEALED = 'harmony-enc:'
SEALED_COLUMNS = {
    'harmony_users': ('totp_secret',),
    'k8s_clusters': ('token', 'kubeconfig'),
    'pfsense_connections': ('password',),
    'wireguard_servers': ('ssh_password', 'private_key'),
    'wireguard_peers': ('private_key', 'preshared_key'),
    'zammad_config': ('token',),
    'kb_config': ('claude_api_key',),
    'oidc_config': ('client_secret',),
    'smtp_config': ('password',),
    # Mots de passe et jetons selon le type ; les adresses de webhook en contiennent
    'notification_channels': ('config',),
    'alert_rules': ('webhook_url',),
    'event_webhooks': ('url',),
    'plugin_registry': ('settings_json',),
}


def _fernet(secret: str) -> Fernet:
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(secret.encode()).digest()))


def _legacy_fernet(secret: str) -> Fernet:
    """Ancien format des clusters : clé tronquée à 32 octets."""
    return Fernet(base64.urlsafe_b64encode(secret.encode()[:32].ljust(32, b'\x00')))


def encrypt(text: str) -> str:
    return _fernet(secret_key()).encrypt(text.encode()).decode()


def decrypt(blob: str) -> str:
    return _fernet(secret_key()).decrypt(blob.encode()).decode()


def seal(text):
    """Valeur à écrire dans une colonne de SEALED_COLUMNS (vide ou absente : inchangée)."""
    return SEALED + encrypt(text) if text else text


def unseal(value):
    if value and value.startswith(SEALED):
        return decrypt(value[len(SEALED):])
    return value


def unseal_row(table: str, row) -> dict:
    """Ligne d'une table de SEALED_COLUMNS, secrets déchiffrés."""
    data = dict(row)
    for column in SEALED_COLUMNS[table]:
        data[column] = unseal(data[column])
    return data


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
    Rechiffre avec la clé actuelle ce qui l'était avec une ancienne, et chiffre
    ce qui était encore en clair.

    Refuse de continuer si un identifiant est illisible : il serait sinon pris
    pour vide, et pourrait être écrasé. Rien n'est écrit dans ce cas.
    """
    updates, unreadable = [], []
    for table, column in _ENCRYPTED_COLUMNS:
        for row in conn.execute(f'SELECT rowid AS row, name, {column} AS blob FROM {table}').fetchall():
            if _try_decrypt(_fernet(secret_key()), row['blob']) is not None:
                continue
            text = _decrypt_legacy(row['blob'])
            if text is None:
                unreadable.append(f'{row["name"]} ({table})')
            else:
                updates.append((table, column, encrypt(text), row['row']))

    for table, columns in SEALED_COLUMNS.items():
        for column in columns:
            for row in conn.execute(f"SELECT rowid AS row, {column} AS value FROM {table}"
                                    f" WHERE {column} != ''").fetchall():
                value = row['value']
                if value.startswith(SEALED):
                    blob = value[len(SEALED):]
                    if _try_decrypt(_fernet(secret_key()), blob) is not None:
                        continue
                    value = _decrypt_legacy(blob)
                if value is None:
                    unreadable.append(f'{table}.{column}')
                else:
                    updates.append((table, column, seal(value), row['row']))

    if unreadable:
        raise ConfigError(
            'Identifiants illisibles avec HARMONY_SECRET_KEY : ' + ', '.join(unreadable) + '.\n'
            'Si la clé a changé, mettre la précédente dans HARMONY_OLD_SECRET_KEY.')

    for table, column, blob, row_id in updates:
        conn.execute(f'UPDATE {table} SET {column}=? WHERE rowid=?', (blob, row_id))
    conn.commit()
    if updates:
        # Sans cela, les anciennes valeurs restent lisibles dans le fichier
        conn.execute('VACUUM')
    return len(updates)
