"""Rôles : admin (tout), viewer (lecture seule), client (son portail)."""

import re

import pytest

from conftest import PASSWORD, bearer, session_token

WS_HEADERS = {'Upgrade': 'websocket', 'Connection': 'Upgrade'}
ACCOUNT = {'auth.me', 'auth.update_me', 'auth.change_password', 'auth.totp_setup', 'auth.totp_confirm', 'auth.totp_disable'}
PUBLIC = {'auth.login', 'auth.logout', 'auth.oidc_authorize', 'auth.oidc_callback',
    'auth.oidc_status', 'auth.oidc_session',
          'health'}
PORTAL = {'portal.portal_me', 'portal.portal_vms'}

# Lectures qui livrent des secrets ou donnent la main sur une machine.
SENSITIVE_READS = [
    '/api/auth/users',
    '/api/auth/oidc/config',
    '/api/auth/api-keys',
    '/api/trusted-servers',
    '/api/audit/',
    '/api/credentials',
    '/api/credentials/1',
    '/api/clients',
    '/api/clients/1',
    '/api/clients/1/credentials',
    '/api/clients/1/reports',
    '/api/reports/history/1/download',
    '/api/smtp',
    '/api/notifications/channels',
    '/api/event-webhooks',
    '/api/alerts/rules',
    '/api/ansible/jobs',
    '/api/postinstall/jobs/1',
    '/api/plugins/x/settings',
    '/api/zammad/config',
    '/api/kb/config',
    '/api/clusters/1/access/users',
    '/api/clusters/1/access/users/a/tokens',
    # journaux et lignes de commande des nœuds
    '/api/logs/aggregate',
    '/api/processes/1/n1',
    '/api/clusters/1/nodes/n1/qemu/100/logs',
    '/api/clusters/1/kubernetes/clusters',
    '/api/clusters/1/vms/qemu/1/cloudinit',
    '/api/clusters/1/nodes/n/qemu/1/screenshot',
    '/api/clusters/1/nodes/n/wireguard/status',
]


def _token(role, username):
    from harmony import db
    from harmony.auth import manager
    if not db.get_harmony_user_by_username(username):
        manager.create_user(username, PASSWORD, role)
    return manager.authenticate(username, PASSWORD)


@pytest.fixture()
def as_role(secured_app):
    """as_role('viewer') → fonction d'appel HTTP authentifiée avec ce rôle."""
    def login(role):
        token = _token(role, f'test-{role}')
        client = secured_app.test_client(use_cookies=False)

        def call(method, url, headers=None, **kw):
            return client.open(url, method=method,
                               headers={**bearer(token), **(headers or {})}, **kw)
        return call
    return login


def _calls(app):
    for rule in app.url_map.iter_rules():
        url = re.sub(r'<(\w+:)?\w+>', '1', rule.rule)
        headers = WS_HEADERS if rule.websocket else {}
        for method in rule.methods - {'OPTIONS', 'HEAD'}:
            yield rule.endpoint, method, url, headers


def test_client_is_confined_to_portal(secured_app, as_role):
    call, reachable, checked = as_role('client'), set(), 0
    for endpoint, method, url, headers in _calls(secured_app):
        if endpoint in ACCOUNT | PUBLIC | PORTAL:
            continue
        checked += 1
        if call(method, url, headers).status_code != 403:
            reachable.add((method, url))
    assert checked > 300
    assert not reachable


def test_viewer_cannot_modify_anything(secured_app, as_role):
    call, allowed, checked = as_role('viewer'), set(), 0
    for endpoint, method, url, headers in _calls(secured_app):
        if method == 'GET' or endpoint in ACCOUNT | PUBLIC:
            continue
        checked += 1
        if call(method, url, headers).status_code != 403:
            allowed.add((method, url))
    assert checked > 150
    assert not allowed


def test_rules_name_real_endpoints(secured_app):
    """Une faute de frappe dans les règles ouvrirait l'accès en silence."""
    from harmony.auth import roles
    assert roles.ADMIN_BLUEPRINTS <= set(secured_app.blueprints)
    named = roles.ADMIN_ENDPOINTS | roles.ACCOUNT_ENDPOINTS | roles.VIEWER_WEBSOCKETS
    assert named <= set(secured_app.view_functions)


@pytest.mark.parametrize('url', SENSITIVE_READS)
def test_viewer_cannot_read_secrets(as_role, url):
    assert as_role('viewer')('GET', url).status_code == 403


@pytest.mark.parametrize('url', [
    '/api/clusters', '/api/alerts/events', '/api/runbooks', '/api/plugins', '/api/sla',
])
def test_viewer_can_read(as_role, url):
    assert as_role('viewer')('GET', url).status_code == 200


@pytest.mark.parametrize('url,role,allowed', [
    ('/ws/metrics', 'admin', True),
    ('/ws/metrics', 'viewer', True),
    ('/ws/metrics', 'client', False),
    ('/api/terminal/ssh', 'admin', True),
    ('/api/terminal/ssh', 'viewer', False),
    ('/api/terminal/ssh', 'client', False),
    ('/api/clusters/1/vms/qemu/1/vncws', 'admin', True),
    ('/api/clusters/1/vms/qemu/1/vncws', 'viewer', False),
])
def test_websockets_by_role(secured_app, url, role, allowed):
    token = _token(role, f'test-{role}')
    with secured_app.test_request_context(url, headers={**WS_HEADERS, **bearer(token)}):
        refusal = secured_app.preprocess_request()
    assert (refusal is None) if allowed else refusal[1] == 403


@pytest.mark.parametrize('role', ['admin', 'viewer', 'client'])
def test_everyone_manages_own_account(as_role, role):
    call = as_role(role)
    assert call('GET', '/api/auth/me').status_code == 200
    assert call('GET', '/api/auth/totp/setup').status_code == 200


@pytest.mark.parametrize('role', ['', 'operator', 'Admin'])
def test_unknown_role_gets_nothing(as_role, role):
    call = as_role(role)
    assert call('GET', '/api/clusters').status_code == 403
    assert call('POST', '/api/clients', json={'name': 'x'}).status_code == 403
    assert call('GET', '/api/auth/me').status_code == 200


def test_portal_works_for_its_client(secured_app, as_role):
    from harmony import db
    from werkzeug.security import generate_password_hash
    created = as_role('admin')('POST', '/api/clients', json={'name': 'ACME'}).get_json()
    db.upsert_client_credentials(created['id'], 'acme', generate_password_hash(PASSWORD))
    http = secured_app.test_client(use_cookies=False)
    token = session_token(http.post('/api/auth/login',
                      json={'username': 'acme', 'password': PASSWORD}))
    me = http.get('/api/portal/me', headers=bearer(token))
    assert me.status_code == 200
    assert me.get_json()['client']['name'] == 'ACME'
    assert http.get('/api/portal/vms', headers=bearer(token)).status_code == 200
    assert http.get('/api/clients', headers=bearer(token)).status_code == 403


def test_role_change_applies_immediately(secured_app):
    from harmony import db
    from harmony.auth import manager
    uid = manager.create_user('retrograde', PASSWORD, 'admin')
    token = manager.authenticate('retrograde', PASSWORD)
    http = secured_app.test_client(use_cookies=False)
    assert http.get('/api/auth/users', headers=bearer(token)).status_code == 200
    user = db.get_harmony_user(uid)
    db.save_harmony_user(uid, user['username'], user['password_hash'], 'viewer')
    assert http.get('/api/auth/users', headers=bearer(token)).status_code == 403


# ── Création de comptes ──────────────────────────────────────────────────────

def _create(call, username, **extra):
    return call('POST', '/api/auth/users',
                json={'username': username, 'password': PASSWORD, **extra})


def test_new_account_is_viewer_unless_asked(as_role):
    resp = _create(as_role('admin'), 'sans-role')
    assert resp.status_code == 201
    assert resp.get_json()['role'] == 'viewer'


def test_admin_can_create_admin(as_role):
    assert _create(as_role('admin'), 'autre-admin', role='admin').get_json()['role'] == 'admin'


@pytest.mark.parametrize('role', ['root', 'Admin', 'client', 5])
def test_invalid_role_is_refused(as_role, role):
    from harmony import db
    assert _create(as_role('admin'), 'mauvais-role', role=role).status_code == 400
    assert db.get_harmony_user_by_username('mauvais-role') is None


@pytest.mark.parametrize('role', ['viewer', 'client'])
def test_no_privilege_escalation(as_role, role):
    from harmony import db
    assert _create(as_role(role), 'intrus', role='admin').status_code == 403
    assert db.get_harmony_user_by_username('intrus') is None
