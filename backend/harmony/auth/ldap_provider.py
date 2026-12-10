# -*- coding: utf-8 -*-
"""
Harmony — Provider d'authentification LDAP optionnel.

Authentification LDAP via la bibliothèque ldap3 (optionnelle).

Configuration via variables d'environnement :
  HARMONY_LDAP_URL          = 'ldap://192.168.1.1:389'
  HARMONY_LDAP_BASE_DN      = 'dc=example,dc=com'
  HARMONY_LDAP_BIND_DN      = 'cn=admin,dc=example,dc=com'
  HARMONY_LDAP_BIND_PASSWORD = 'secret'
  HARMONY_LDAP_USER_FILTER  = '(uid={username})'   # {username} est remplacé

Si ldap3 n'est pas installé, is_enabled() retourne False sans lever d'exception.
"""

import os
import logging
from typing import Optional, Tuple

logger = logging.getLogger('harmony.auth.ldap')

try:
    import ldap3
    _LDAP3_AVAILABLE = True
except ImportError:
    _LDAP3_AVAILABLE = False


class LDAPProvider:
    """Provider d'authentification LDAP optionnel pour Harmony."""

    def is_enabled(self) -> bool:
        """Retourne True si LDAP est configuré ET que ldap3 est disponible."""
        if not _LDAP3_AVAILABLE:
            return False
        return bool(os.environ.get('HARMONY_LDAP_URL', '').strip())

    def _config(self) -> dict:
        return {
            'url':           os.environ.get('HARMONY_LDAP_URL', '').strip(),
            'base_dn':       os.environ.get('HARMONY_LDAP_BASE_DN', '').strip(),
            'bind_dn':       os.environ.get('HARMONY_LDAP_BIND_DN', '').strip(),
            'bind_password': os.environ.get('HARMONY_LDAP_BIND_PASSWORD', '').strip(),
            'user_filter':   os.environ.get('HARMONY_LDAP_USER_FILTER', '(uid={username})').strip(),
        }

    def authenticate(self, username: str, password: str) -> Optional[dict]:
        """
        Tente d'authentifier l'utilisateur via LDAP.
        Retourne un dict {id, username, role='viewer'} si succès, None sinon.
        """
        if not self.is_enabled():
            return None

        cfg = self._config()
        try:
            server = ldap3.Server(cfg['url'], get_info=ldap3.ALL)

            # Connexion avec le compte de service pour rechercher l'utilisateur
            conn = ldap3.Connection(
                server,
                user=cfg['bind_dn'],
                password=cfg['bind_password'],
                auto_bind=True,
            )

            # Rechercher l'utilisateur
            user_filter = cfg['user_filter'].replace('{username}', ldap3.utils.conv.escape_filter_chars(username))
            conn.search(
                search_base=cfg['base_dn'],
                search_filter=user_filter,
                attributes=['dn', 'cn', 'mail', 'uid'],
            )

            if not conn.entries:
                logger.debug(f'LDAP: utilisateur {username!r} introuvable')
                return None

            user_dn = conn.entries[0].entry_dn

            # Vérifier le mot de passe en se liant avec les credentials utilisateur
            user_conn = ldap3.Connection(
                server,
                user=user_dn,
                password=password,
            )
            if not user_conn.bind():
                logger.debug(f'LDAP: mot de passe invalide pour {username!r}')
                return None

            # Construire un ID stable basé sur le DN
            import hashlib
            uid = hashlib.md5(user_dn.encode()).hexdigest()

            logger.info(f'LDAP: authentification réussie pour {username!r}')
            return {
                'id':       f'ldap-{uid}',
                'username': username,
                'role':     'viewer',
            }

        except ldap3.core.exceptions.LDAPException as e:
            logger.warning(f'LDAP auth error pour {username!r}: {e}')
            return None
        except Exception as e:
            logger.warning(f'LDAP erreur inattendue pour {username!r}: {e}')
            return None

    def test_connection(self) -> Tuple[bool, str]:
        """
        Teste la connexion LDAP avec le compte de service.
        Retourne (ok: bool, message: str).
        """
        if not _LDAP3_AVAILABLE:
            return False, 'ldap3 non installé (pip install ldap3)'
        if not self.is_enabled():
            return False, 'LDAP non configuré (HARMONY_LDAP_URL manquant)'

        cfg = self._config()
        try:
            server = ldap3.Server(cfg['url'], get_info=ldap3.ALL, connect_timeout=5)
            conn = ldap3.Connection(
                server,
                user=cfg['bind_dn'],
                password=cfg['bind_password'],
                auto_bind=True,
            )
            conn.unbind()
            return True, f'Connexion LDAP OK: {cfg["url"]}'
        except ldap3.core.exceptions.LDAPException as e:
            return False, f'Erreur LDAP: {e}'
        except Exception as e:
            return False, f'Erreur: {e}'


# Instance singleton
ldap_provider = LDAPProvider()
