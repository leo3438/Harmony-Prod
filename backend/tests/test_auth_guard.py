"""Contrôle d'accès : sans session valide, seules les routes publiques répondent."""

import re

import pytest

from conftest import PASSWORD, bearer, session_token

# Liste écrite en dur : rendre une route publique doit être un choix explicite,
# visible dans ce test.
EXPECTED_PUBLIC = {
    'auth.login', 'auth.logout', 'auth.oidc_authorize', 'auth.oidc_callback',
    'auth.oidc_status', 'auth.oidc_session',
    'health',
}
WS_HEADERS = {'Upgrade': 'websocket', 'Connection': 'Upgrade'}


@pytest.fixture()
def browser(secured_app):
    """Client qui garde ses cookies, comme un navigateur."""
    return secured_app.test_client()


def _login(client):
    resp = client.post('/api/auth/login', json={'username': 'admin', 'password': PASSWORD})
    assert resp.status_code == 200
    return resp


def _url(rule):
    return re.sub(r'<(\w+:)?\w+>', '1', rule.rule)


def test_every_route_is_closed_to_anonymous(secured_app, anon):
    open_endpoints, checked = set(), 0
    for rule in secured_app.url_map.iter_rules():
        if rule.endpoint in EXPECTED_PUBLIC:
            continue
        for method in rule.methods - {'OPTIONS', 'HEAD'}:
            resp = anon.open(_url(rule), method=method,
                             headers=WS_HEADERS if rule.websocket else {})
            checked += 1
            if resp.status_code != 401:
                open_endpoints.add((method, rule.rule, resp.status_code))
    assert checked > 300
    assert not open_endpoints


def test_public_list_matches(secured_app):
    from harmony.auth.guard import PUBLIC_ENDPOINTS
    assert set(PUBLIC_ENDPOINTS) == EXPECTED_PUBLIC
    assert EXPECTED_PUBLIC <= set(secured_app.view_functions)


def test_public_routes_stay_reachable(anon):
    assert anon.get('/api/health').status_code == 200
    assert anon.post('/api/auth/login', json={}).status_code == 400
    assert anon.post('/api/auth/logout').status_code == 200


def test_refusal_is_json(anon):
    resp = anon.get('/api/clusters')
    assert resp.status_code == 401
    assert resp.get_json()['error']


@pytest.mark.parametrize('header', ['', 'Bearer ', 'Bearer inconnu', 'Basic YWRtaW46YWRtaW4='])
def test_bad_tokens_are_refused(anon, header):
    assert anon.get('/api/clusters', headers={'Authorization': header}).status_code == 401


def test_bearer_gives_access(browser, anon):
    token = session_token(_login(browser))
    assert anon.get('/api/clusters', headers=bearer(token)).status_code == 200


def test_expired_session_is_refused(anon):
    from harmony import db
    user = db.get_harmony_user_by_username('admin')
    db.save_harmony_session('expire', user['id'], '2020-01-01T00:00:00+00:00')
    assert anon.get('/api/clusters', headers=bearer('expire')).status_code == 401


def test_deleted_user_loses_access(anon):
    from harmony import db
    from harmony.auth import manager
    uid = manager.create_user('ephemere', PASSWORD)
    token = manager.authenticate('ephemere', PASSWORD)
    assert anon.get('/api/clusters', headers=bearer(token)).status_code == 200
    db.delete_harmony_user(uid)
    assert anon.get('/api/clusters', headers=bearer(token)).status_code == 401


def test_cookie_flags(browser):
    cookie = _login(browser).headers['Set-Cookie']
    assert 'HttpOnly' in cookie
    assert 'SameSite=Strict' in cookie
    assert 'Secure' not in cookie


def test_cookie_is_secure_behind_https(browser):
    resp = browser.post('/api/auth/login', headers={'X-Forwarded-Proto': 'https'},
                        json={'username': 'admin', 'password': PASSWORD})
    assert 'Secure' in resp.headers['Set-Cookie']


def test_cookie_modifies_only_with_the_harmony_header(browser):
    """Le cookie part tout seul : sans l'en-tête de l'interface, ce serait du CSRF."""
    login = _login(browser)
    assert 'token' not in login.get_json()  # le code de la page ne voit pas le jeton
    assert browser.get('/api/clusters').status_code == 200
    assert browser.post('/api/clients', json={'name': 'x'}).status_code == 403
    assert browser.delete('/api/clients/1').status_code == 403
    assert browser.post('/api/clients', json={'name': 'x'},
                        headers={'X-Harmony-Request': '0'}).status_code == 403
    r = browser.post('/api/clients', json={'name': 'x'}, headers={'X-Harmony-Request': '1'})
    assert r.status_code == 201, r.get_json()


def test_logout_revokes_session(browser, anon):
    token = session_token(_login(browser))
    browser.post('/api/auth/logout', headers=bearer(token))
    assert browser.get('/api/clusters').status_code == 401
    assert anon.get('/api/clusters', headers=bearer(token)).status_code == 401


def test_logout_revokes_cookie_session_withoutbearer(browser, anon):
    token = session_token(_login(browser))
    browser.post('/api/auth/logout')
    assert anon.get('/api/clusters', headers=bearer(token)).status_code == 401


@pytest.mark.parametrize('origin,allowed', [
    ('http://localhost', True),
    ('http://localhost:9999', False),
    ('https://pirate.example', False),
    ('null', False),
])
def test_websocket_checks_origin(secured_app, origin, allowed):
    from harmony.auth import manager
    token = manager.authenticate('admin', PASSWORD)
    with secured_app.test_request_context(
        '/ws/metrics', headers={**WS_HEADERS, **bearer(token), 'Origin': origin},
    ):
        refusal = secured_app.preprocess_request()
    if allowed:
        assert refusal is None
    else:
        assert refusal[1] == 403


def test_websocket_accepts_configured_origin(secured_app, monkeypatch):
    from harmony.auth import manager
    monkeypatch.setenv('CORS_ORIGINS', 'http://autre.test, http://front.test')
    token = manager.authenticate('admin', PASSWORD)
    with secured_app.test_request_context(
        '/ws/metrics', headers={**WS_HEADERS, **bearer(token), 'Origin': 'http://front.test'},
    ):
        assert secured_app.preprocess_request() is None


def test_cors_does_not_share_credentials_by_default(anon):
    resp = anon.get('/api/health', headers={'Origin': 'https://pirate.example'})
    assert 'Access-Control-Allow-Credentials' not in resp.headers


def test_cors_preflight_is_not_blocked(anon):
    assert anon.options('/api/clusters').status_code == 200


@pytest.mark.parametrize('value,enabled', [
    (None, True), ('', True), ('true', True), ('nimporte', True),
    ('false', False), ('FALSE', False), ('0', False),
])
def test_auth_is_on_unless_explicitly_disabled(monkeypatch, value, enabled):
    from harmony.auth.guard import auth_enabled
    if value is None:
        monkeypatch.delenv('HARMONY_AUTH_ENABLED', raising=False)
    else:
        monkeypatch.setenv('HARMONY_AUTH_ENABLED', value)
    assert auth_enabled() is enabled


def test_disabled_auth_opens_api(anon, monkeypatch):
    monkeypatch.setenv('HARMONY_AUTH_ENABLED', 'false')
    assert anon.get('/api/clusters').status_code == 200


def test_sso_callback_is_never_guessed(secured_app):
    """Sans adresse enregistrée, le backend n'en invente pas une fausse."""
    from harmony import db
    assert db.get_oidc_config()['redirect_uri'] == ''


# ── /metrics (Prometheus) ────────────────────────────────────────────────────

def test_metrics_need_a_session_or_a_key(anon, browser):
    from harmony import db
    assert anon.get('/metrics').status_code == 401
    token = session_token(_login(browser))
    assert browser.get('/metrics').status_code == 200  # ouvert dans un onglet
    key = anon.post('/api/auth/api-keys', headers=bearer(token), json={'name': 'prometheus', 'role': 'viewer'}).get_json()
    response = anon.get('/metrics', headers=bearer(key['key_secret']))
    assert response.status_code == 200 and 'harmony_info' in response.text
    for k in db.list_api_keys():
        db.revoke_api_key(k['id'])
    assert anon.get('/metrics', headers=bearer(key['key_secret'])).status_code == 401


# ── Journal d'audit : qui a fait quoi ────────────────────────────────────────

def _last():
    from harmony import db
    entry = db.load_audit_log(limit=1)[0]
    return entry['path'], entry['status'], entry['username']


def test_audit_names_the_account(anon, browser):
    from harmony import db
    from harmony.auth import manager
    token = session_token(_login(browser))
    assert _last() == ('/api/auth/login', 200, 'admin')
    anon.post('/api/clusters', headers=bearer(token), json={})
    assert _last() == ('/api/clusters', 400, 'admin')

    key = anon.post('/api/auth/api-keys', headers=bearer(token), json={'name': 'nuit', 'role': 'viewer'}).get_json()
    anon.post('/api/clusters', headers=bearer(key['key_secret']), json={})
    assert _last() == ('/api/clusters', 403, 'clé nuit')  # même refusée

    uid = manager.create_user('parti', PASSWORD)
    gone = manager.open_session(uid)
    anon.post('/api/clusters', headers=bearer(gone), json={})
    db.remove_user(uid)
    assert _last() == ('/api/clusters', 400, 'parti')  # reste après la suppression du compte

    anon.post('/api/auth/logout', headers=bearer(token))
    assert _last() == ('/api/auth/logout', 200, 'admin')
    anon.post('/api/clusters', headers=bearer(token), json={})
    assert _last() == ('/api/clusters', 401, '')
    for k in db.list_api_keys():
        db.revoke_api_key(k['id'])


def test_failed_login_is_not_attributed(anon):
    anon.post('/api/auth/login', json={'username': 'admin', 'password': 'faux'})
    assert _last() == ('/api/auth/login', 401, '')


def test_audit_names_who_opened_a_console(secured_app):
    from flask import g
    from harmony.auth.middleware import audit_console
    with secured_app.test_request_context():
        g.audit_user = 'alix'
        audit_console('VNC', 'c1/qemu/100', opened=True)
    assert _last() == ('c1/qemu/100', 200, 'alix')
