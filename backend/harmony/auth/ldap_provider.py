# -*- coding: utf-8 -*-
"""
Harmony — connexion par un annuaire LDAP ou Active Directory.

Réglages : plugin « LDAP / Active Directory ». La connexion est toujours chiffrée
(ldaps://, ou StartTLS pour ldap://), car le mot de passe y passe.
"""

import logging
from urllib.parse import urlsplit

import ldap3
from ldap3.core.exceptions import LDAPException
from ldap3.utils.conv import escape_filter_chars

from harmony import db, trust

logger = logging.getLogger('harmony.auth.ldap')

PLUGIN_ID = 'plugin-ldap'
DEFAULT_FILTER = '(sAMAccountName={username})'
TIMEOUT = 10


class LdapUnavailable(Exception):
    """L'annuaire ne répond pas ou est mal réglé : on ne sait pas si le mot de passe est bon."""


def is_enabled() -> bool:
    return db.is_plugin_enabled(PLUGIN_ID)


def _connect(settings: dict, user: str = None, password: str = None) -> ldap3.Connection:
    """Connexion chiffrée à un serveur vérifié. Rien d'autre n'est encore envoyé."""
    url = urlsplit(settings.get('url') or '')
    if url.scheme not in ('ldap', 'ldaps') or not url.hostname or not settings.get('base_dn'):
        raise LdapUnavailable('URL ou Base DN manquante')
    secure = url.scheme == 'ldaps'
    port = url.port or (636 if secure else 389)
    server = ldap3.Server(url.hostname, port, use_ssl=secure, get_info=ldap3.NONE, connect_timeout=TIMEOUT,
                          tls=ldap3.Tls(validate=trust.UNVERIFIED, sni=url.hostname))
    # auto_referrals : sinon les identifiants partiraient vers un serveur désigné par l'annuaire
    conn = ldap3.Connection(server, user=user, password=password, receive_timeout=TIMEOUT,
                            auto_referrals=False, check_names=False)
    try:
        conn.open(read_server_info=False)
        if not secure:
            conn.start_tls(read_server_info=False)
        conn.socket.do_handshake()
        trust.check_peer(url.hostname, port, conn.socket)
    except BaseException:
        conn.strategy.close()
        raise
    return conn


def _find(settings: dict, username: str):
    """(DN, identifiant stable) de la seule personne correspondante, sinon None."""
    conn = _connect(settings, settings.get('bind_dn') or None, settings.get('bind_password') or None)
    try:
        if not conn.bind():
            raise LdapUnavailable(f"compte de service refusé ({conn.result['description']})")
        query = (settings.get('user_filter') or DEFAULT_FILTER).replace(
            '{username}', escape_filter_chars(username))
        conn.search(settings['base_dn'], query, attributes=['entryUUID', 'objectGUID'], size_limit=2)
        if conn.result['result'] not in (0, 4):  # succès, ou plus de 2 réponses
            raise LdapUnavailable(f"recherche refusée ({conn.result['description']})")
        people = [e for e in conn.response or [] if e['type'] == 'searchResEntry']
    finally:
        conn.unbind()
    if len(people) != 1:
        if people:
            logger.warning('[ldap] plusieurs personnes correspondent à %r : refusé', username)
        return None
    raw = {k.lower(): v for k, v in people[0]['raw_attributes'].items()}
    # Survit à un changement de nom, contrairement au DN
    stable = next((v[0] for k in ('objectguid', 'entryuuid') if (v := raw.get(k))), None)
    return people[0]['dn'], stable.hex() if stable else people[0]['dn'].lower()


def authenticate(username: str, password: str):
    """Identifiant stable de la personne si le mot de passe est bon, sinon None."""
    if not password:  # un annuaire accepte un mot de passe vide comme une connexion anonyme
        return None
    settings = db.get_plugin_settings(PLUGIN_ID)
    try:
        found = _find(settings, username)
        if not found:
            return None
        dn, stable = found
        conn = _connect(settings, dn, password)
        try:
            return stable if conn.bind() else None
        finally:
            conn.unbind()
    except LdapUnavailable as e:
        logger.warning('[ldap] %s', e)
        raise
    except (LDAPException, OSError) as e:
        logger.warning('[ldap] %s', e)
        raise LdapUnavailable(str(e)) from e
