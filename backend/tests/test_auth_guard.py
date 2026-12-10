# -*- coding: utf-8 -*-
"""Contrôle d'accès : sans session valide, seules les routes publiques répondent."""

import re

import pytest

from conftest import PASSWORD, bearer

# Liste écrite en dur : rendre une route publique doit être un choix explicite,
# visible dans ce test.
EXPECTED_PUBLIC = {
    'auth.login', 'auth.logout', 'auth.oidc_authorize', 'auth.oidc_callback',
    'auth.oidc_status', 'auth.oidc_session',
    'health', 'prometheus_metrics',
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
    token = _login(browser).get_json()['token']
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


def test_cookie_can_read_but_not_modify(browser):
    """Le cookie part tout seul : l'accepter en écriture ouvrirait au CSRF."""
    _login(browser)
    assert browser.get('/api/clusters').status_code == 200
    assert browser.post('/api/clients', json={'name': 'x'}).status_code == 401
    assert browser.delete('/api/clients/1').status_code == 401


def test_logout_revokes_session(browser, anon):
    token = _login(browser).get_json()['token']
    browser.post('/api/auth/logout', headers=bearer(token))
    assert browser.get('/api/clusters').status_code == 401
    assert anon.get('/api/clusters', headers=bearer(token)).status_code == 401


def test_logout_revokes_cookie_session_withoutbearer(browser, anon):
    token = _login(browser).get_json()['token']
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
