# -*- coding: utf-8 -*-
"""
Harmony — connexion SSO (OpenID Connect).

Compatible Google, Keycloak, Authentik, Zitadel, etc. Configuration en base.
L'état de la connexion en cours voyage chiffré dans un cookie du navigateur :
rien à garder côté serveur, et une réponse destinée à un autre est refusée.
"""

import base64
import hashlib
import json
import logging
import secrets
import time
import uuid
from urllib.parse import urlencode

import requests
from werkzeug.security import generate_password_hash

from harmony import crypto, db
from harmony.auth.roles import VIEWER

logger = logging.getLogger('harmony.auth.oidc')

LOGIN_TTL = 600   # durée d'une connexion chez le fournisseur
TICKET_TTL = 60   # délai pour que la page récupère sa session


class SsoError(Exception):
    """Connexion SSO refusée. `code` est traduit en message par la page de connexion."""

    def __init__(self, code: str, detail: str = ''):
        super().__init__(detail or code)
        self.code = code


def seal(kind: str, data: dict, ttl: int) -> str:
    return crypto.encrypt(json.dumps({'kind': kind, 'exp': time.time() + ttl, 'data': data}))


def unseal(kind: str, blob: str):
    """Contenu d'un `seal` du même type et encore valable, sinon None."""
    try:
        sealed = json.loads(crypto.decrypt(blob))
        if sealed['kind'] == kind and sealed['exp'] > time.time():
            return sealed['data']
    except Exception:  # absent, falsifié ou illisible
        pass
    return None


def parse_allowed(text: str) -> list:
    """Adresses (nom@domaine) ou domaines (@domaine) autorisés, sans doublon."""
    entries = list(dict.fromkeys(text.replace(',', ' ').replace(';', ' ').lower().split()))
    for entry in entries:
        name, at, domain = entry.rpartition('@')
        if not at or '@' in name or '.' not in domain.strip('.'):
            raise ValueError(f'Adresse autorisée invalide : {entry}')
    return entries


def is_allowed_email(email: str, allowed: list) -> bool:
    return email in allowed or '@' + email.rpartition('@')[2] in allowed


class OIDCProvider:
    def __init__(self, cfg: dict):
        self.enabled = bool(cfg.get('enabled'))
        self.client_id = cfg.get('client_id', '')
        self.client_secret = cfg.get('client_secret', '')
        self.discovery_url = cfg.get('discovery_url', '')
        self.redirect_uri = cfg.get('redirect_uri', '')
        self.allowed = parse_allowed(cfg.get('allowed_emails', ''))
        self._config = None

    def is_enabled(self) -> bool:
        return bool(self.enabled and self.client_id and self.client_secret
                    and self.discovery_url and self.redirect_uri)

    def _discover(self) -> dict:
        if self._config is None:
            try:
                r = requests.get(self.discovery_url, timeout=5)
                r.raise_for_status()
                config = r.json()
                for key in ('issuer', 'authorization_endpoint', 'token_endpoint', 'userinfo_endpoint'):
                    config[key]
            except Exception as e:
                raise SsoError('unavailable', f'découverte : {e!r}') from e
            self._config = config
        return self._config

    def start_login(self) -> tuple:
        """Retourne (adresse du fournisseur, contenu du cookie de connexion)."""
        endpoint = self._discover()['authorization_endpoint']
        state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
        challenge = base64.urlsafe_b64encode(
            hashlib.sha256(verifier.encode()).digest()).rstrip(b'=').decode()
        query = urlencode({
            'client_id': self.client_id,
            'response_type': 'code',
            'scope': 'openid email profile',
            'redirect_uri': self.redirect_uri,
            'state': state,
            'code_challenge': challenge,
            'code_challenge_method': 'S256',
        })
        cookie = seal('login', {'state': state, 'verifier': verifier}, LOGIN_TTL)
        return f"{endpoint}{'&' if '?' in endpoint else '?'}{query}", cookie

    def finish_login(self, args, cookie: str) -> dict:
        """Vérifie le retour du fournisseur et retourne le compte Harmony."""
        pending = unseal('login', cookie)
        if not pending or not secrets.compare_digest(
                pending['state'].encode(), args.get('state', '').encode()):
            raise SsoError('expired')
        if not args.get('code'):
            raise SsoError('refused', f"réponse du fournisseur : {args.get('error', '')!r}")
        return self._account(self._identity(args['code'], pending['verifier']))

    def _identity(self, code: str, verifier: str) -> dict:
        config = self._discover()
        try:
            r = requests.post(config['token_endpoint'], timeout=10, allow_redirects=False, data={
                'grant_type': 'authorization_code',
                'code': code,
                'redirect_uri': self.redirect_uri,
                'client_id': self.client_id,
                'client_secret': self.client_secret,
                'code_verifier': verifier,
            })
            r.raise_for_status()
            access = r.json()['access_token']
            r = requests.get(config['userinfo_endpoint'], timeout=5, allow_redirects=False,
                             headers={'Authorization': f'Bearer {access}'})
            r.raise_for_status()
            identity = r.json()
            if not identity['sub']:
                raise ValueError('identifiant absent')
        except Exception as e:
            raise SsoError('failed', f'échange : {e!r}') from e
        return identity

    def _account(self, identity: dict) -> dict:
        """
        Compte lié à cette identité, créé en lecture seule la première fois.

        Jamais relié d'après le nom : il se choisit chez le fournisseur, et « admin »
        donnerait le compte admin.
        """
        email = str(identity.get('email') or '').strip().lower()
        if not is_allowed_email(email, self.allowed):
            raise SsoError('not_allowed', f'adresse {email!r}')
        # Sans cela, il suffirait de déclarer l'adresse de quelqu'un d'autre
        if str(identity.get('email_verified')).lower() != 'true':
            raise SsoError('unverified', f'adresse {email!r}')

        issuer, subject = self._discover()['issuer'], str(identity['sub'])
        user = db.get_sso_user(issuer, subject)
        if user:
            return user
        if db.get_harmony_user_by_username(email):
            raise SsoError('account_exists', f'compte {email!r}')
        uid = str(uuid.uuid4())
        db.save_harmony_user(uid, email, generate_password_hash(secrets.token_urlsafe(32)), VIEWER)
        db.link_sso_user(issuer, subject, uid)
        logger.info('[sso] compte créé en lecture seule : %r', email)
        return db.get_harmony_user(uid)


def get_oidc_provider() -> OIDCProvider:
    return OIDCProvider(db.get_oidc_config())
