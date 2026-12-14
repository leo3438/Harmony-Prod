"""Connexion SSO, avec un faux fournisseur OpenID Connect."""

import base64
import hashlib
from urllib.parse import parse_qs, urlsplit

import pytest

from conftest import PASSWORD, bearer, session_token
from harmony import db
from harmony.auth import manager, oidc_provider
from harmony.auth.oidc_provider import seal, unseal

IDP = 'https://idp.test'
CONFIG = {'enabled': 1, 'provider_name': 'custom', 'client_id': 'harmony', 'client_secret': 'secret-sso',
          'discovery_url': f'{IDP}/.well-known/openid-configuration',
          'redirect_uri': 'https://harmony.test/api/auth/oidc/callback', 'button_label': 'Entrer',
          'allowed_emails': '@exemple.fr\nami@ailleurs.fr'}


class Reply:
    def __init__(self, data, ok=True):
        self._data, self._ok = data, ok

    def raise_for_status(self):
        if not self._ok:
            raise RuntimeError('refusé')

    def json(self):
        return self._data


class Provider:
    """Vérifie le code et sa preuve PKCE, comme un vrai."""

    def __init__(self):
        self.up, self.challenge = True, None
        self.person = {'sub': '42', 'email': 'Alix@Exemple.fr', 'email_verified': True}

    def get(self, url, **kw):
        if not self.up:
            raise ConnectionError('arrêté')
        if url.endswith('openid-configuration'):
            return Reply({'issuer': IDP, 'authorization_endpoint': f'{IDP}/auth',
                          'token_endpoint': f'{IDP}/token', 'userinfo_endpoint': f'{IDP}/me'})
        return Reply(self.person, kw['headers']['Authorization'] == 'Bearer acces')

    def post(self, url, data, **kw):
        proof = base64.urlsafe_b64encode(hashlib.sha256(data['code_verifier'].encode()).digest())
        ok = data['code'] == 'bon' and proof.rstrip(b'=').decode() == self.challenge
        return Reply({'access_token': 'acces'}, ok)


@pytest.fixture()
def idp(secured_app, monkeypatch):
    provider = Provider()
    monkeypatch.setattr(oidc_provider, 'requests', provider)
    db.save_oidc_config(CONFIG)
    yield provider
    for user in db.load_harmony_users():
        if user['username'] != 'admin':
            db.delete_harmony_user(user['id'])


@pytest.fixture()
def browser(secured_app):
    return secured_app.test_client()


def start(browser, idp):
    """Part chez le fournisseur ; retourne le `state`."""
    r = browser.get('/api/auth/oidc/authorize')
    assert r.status_code == 302 and r.location.startswith(f'{IDP}/auth?')
    query = parse_qs(urlsplit(r.location).query)
    assert query['code_challenge_method'] == ['S256']
    idp.challenge = query['code_challenge'][0]
    return query['state'][0]


def come_back(browser, state, code='bon'):
    return browser.get('/api/auth/oidc/callback', query_string={'state': state, 'code': code})


def full_login(browser, idp):
    back = come_back(browser, start(browser, idp))
    return back, browser.post('/api/auth/oidc/session')


def names():
    return {u['username'] for u in db.load_harmony_users()}


def test_first_login_creates_a_read_only_account(browser, idp, anon):
    back, session = full_login(browser, idp)
    assert back.location == '/login#sso=ok'
    body = session.get_json()
    assert (body['user']['username'], body['user']['role']) == ('alix@exemple.fr', 'viewer')
    token = session_token(session)
    assert 'token' not in body
    assert anon.get('/api/auth/me', headers=bearer(token)).status_code == 200
    assert anon.post('/api/clusters', headers=bearer(token), json={}).status_code == 403


def test_no_token_in_any_address_and_cookies_are_hidden(browser, idp):
    back, session = full_login(browser, idp)
    assert session_token(session) not in back.location
    cookies = [c for c in back.headers.getlist('Set-Cookie') if 'ticket' in c]
    assert len(cookies) == 1 and 'HttpOnly' in cookies[0] and 'SameSite=Strict' in cookies[0]


def test_ticket_is_dropped_after_use(browser, idp):
    full_login(browser, idp)
    assert browser.post('/api/auth/oidc/session').status_code == 401


def test_same_person_gets_the_same_account(browser, idp):
    first = full_login(browser, idp)[1].get_json()['user']['id']
    idp.person['email'] = 'nouveau-nom@exemple.fr'
    assert full_login(browser, idp)[1].get_json()['user']['id'] == first


def test_role_chosen_by_an_admin_is_kept(browser, idp):
    user = db.get_harmony_user(full_login(browser, idp)[1].get_json()['user']['id'])
    db.save_harmony_user(user['id'], user['username'], user['password_hash'], 'admin')
    assert full_login(browser, idp)[1].get_json()['user']['role'] == 'admin'


@pytest.mark.parametrize('state', ['', 'invente', 'é'])
def test_wrong_state_is_refused(browser, idp, state):
    start(browser, idp)
    assert come_back(browser, state).location == '/login#sso_error=expired'
    assert browser.post('/api/auth/oidc/session').status_code == 401


def test_login_started_by_someone_else_is_refused(browser, idp, secured_app):
    state = start(secured_app.test_client(), idp)
    assert come_back(browser, state).location == '/login#sso_error=expired'


def test_code_is_bound_to_the_login(browser, idp):
    state = start(browser, idp)
    idp.challenge = 'un-autre'
    assert come_back(browser, state).location == '/login#sso_error=failed'


@pytest.mark.parametrize('person,error', [
    ({'email': 'x@inconnu.fr'}, 'not_allowed'),
    ({'email': 'x@exemple.fr.pirate.net'}, 'not_allowed'),
    ({'email': 'autre@ailleurs.fr'}, 'not_allowed'),
    ({'email': None}, 'not_allowed'),
    ({'email_verified': False}, 'unverified'),
    ({'email_verified': None}, 'unverified'),
    ({'sub': ''}, 'failed'),
])
def test_unknown_people_are_refused(browser, idp, person, error):
    before = names()
    idp.person.update(person)
    assert come_back(browser, start(browser, idp)).location == f'/login#sso_error={error}'
    assert names() == before


def test_removing_an_address_closes_the_door(browser, idp):
    full_login(browser, idp)
    db.save_oidc_config({**CONFIG, 'allowed_emails': 'ami@ailleurs.fr'})
    assert come_back(browser, start(browser, idp)).location == '/login#sso_error=not_allowed'


def test_username_claimed_at_the_provider_gives_nothing(browser, idp):
    idp.person['preferred_username'] = 'admin'
    assert full_login(browser, idp)[1].get_json()['user']['role'] == 'viewer'


def test_local_account_is_never_taken_over(browser, idp):
    manager.create_user('alix@exemple.fr', PASSWORD, 'admin')
    assert come_back(browser, start(browser, idp)).location == '/login#sso_error=account_exists'


def test_refusal_at_the_provider(browser, idp):
    state = start(browser, idp)
    r = browser.get('/api/auth/oidc/callback', query_string={'state': state, 'error': 'access_denied'})
    assert r.location == '/login#sso_error=refused'


def test_provider_down(browser, idp):
    idp.up = False
    assert browser.get('/api/auth/oidc/authorize').location == '/login#sso_error=unavailable'


@pytest.mark.parametrize('enabled', [0, 1])
def test_status_says_enough_for_the_button_and_no_more(anon, idp, enabled):
    db.save_oidc_config({**CONFIG, 'enabled': enabled})
    assert anon.get('/api/auth/oidc/status').get_json() == {'enabled': bool(enabled), 'button_label': 'Entrer'}


def test_switched_off_means_off(browser, idp):
    state = start(browser, idp)
    db.save_oidc_config({**CONFIG, 'enabled': 0})
    assert come_back(browser, state).location == '/login#sso_error=unavailable'
    assert browser.get('/api/auth/oidc/authorize').location == '/login#sso_error=unavailable'


def test_sealed_values_cannot_be_swapped_forged_or_kept():
    assert unseal('ticket', seal('ticket', {'user': '1'}, 60)) == {'user': '1'}
    assert unseal('ticket', seal('login', {'user': '1'}, 60)) is None
    assert unseal('ticket', seal('ticket', {'user': '1'}, -1)) is None
    assert unseal('ticket', '') is None and unseal('ticket', 'invente') is None


@pytest.mark.parametrize('change,status', [
    ({}, 200), ({'client_secret': '***'}, 200),
    ({'allowed_emails': ''}, 400), ({'allowed_emails': 'pas-une-adresse'}, 400),
    ({'allowed_emails': '@'}, 400), ({'client_id': ''}, 400), ({'redirect_uri': ''}, 400),
    ({'enabled': 0, 'allowed_emails': ''}, 200),
])
def test_unusable_settings_are_refused(anon, idp, change, status):
    admin = bearer(manager.authenticate('admin', PASSWORD))
    assert anon.put('/api/auth/oidc/config', headers=admin, json={**CONFIG, **change}).status_code == status
