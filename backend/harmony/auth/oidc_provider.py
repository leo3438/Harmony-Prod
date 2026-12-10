# -*- coding: utf-8 -*-
"""
Authentification OIDC (OpenID Connect).
Compatible : Google, GitHub, Keycloak, Authentik, Zitadel, etc.
Config via DB (table oidc_config).
"""

import logging

logger = logging.getLogger('harmony.auth.oidc')


class OIDCProvider:
    def __init__(self, cfg: dict):
        self.client_id = cfg.get('client_id', '')
        self.client_secret = cfg.get('client_secret', '')
        self.discovery_url = cfg.get('discovery_url', '')
        self.redirect_uri = cfg.get('redirect_uri', 'http://localhost:5000/api/auth/oidc/callback')
        self._config = None

    def is_enabled(self) -> bool:
        return bool(self.client_id and self.client_secret and self.discovery_url)

    def _get_config(self) -> dict:
        if not self._config:
            import requests
            r = requests.get(self.discovery_url, timeout=5)
            self._config = r.json()
        return self._config

    def get_auth_url(self, state: str) -> str:
        cfg = self._get_config()
        auth_ep = cfg['authorization_endpoint']
        params = {
            'client_id': self.client_id,
            'response_type': 'code',
            'scope': 'openid email profile',
            'redirect_uri': self.redirect_uri,
            'state': state,
        }
        from urllib.parse import urlencode
        return f"{auth_ep}?{urlencode(params)}"

    def exchange_code(self, code: str) -> dict | None:
        """Échange le code contre un token et retourne les infos utilisateur."""
        import requests
        cfg = self._get_config()
        try:
            r = requests.post(cfg['token_endpoint'], data={
                'grant_type': 'authorization_code',
                'code': code,
                'redirect_uri': self.redirect_uri,
                'client_id': self.client_id,
                'client_secret': self.client_secret,
            }, timeout=10)
            tokens = r.json()
            access_token = tokens.get('access_token')
            if not access_token:
                return None
            userinfo = requests.get(cfg['userinfo_endpoint'],
                headers={'Authorization': f'Bearer {access_token}'}, timeout=5).json()
            return {
                'id': userinfo.get('sub', ''),
                'username': userinfo.get('preferred_username') or userinfo.get('email', '').split('@')[0],
                'email': userinfo.get('email', ''),
                'name': userinfo.get('name', ''),
                'role': 'admin',
            }
        except Exception as e:
            logger.warning(f'[oidc] exchange_code error: {e}')
            return None


def get_oidc_provider() -> OIDCProvider:
    try:
        from harmony.db import get_oidc_config
        cfg = get_oidc_config()
        return OIDCProvider(cfg)
    except Exception:
        return OIDCProvider({})
