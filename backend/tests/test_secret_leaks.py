# -*- coding: utf-8 -*-
"""Les secrets ne doivent sortir ni par l'API, ni par le journal d'audit."""

import base64
import json
import sqlite3

import pytest

from conftest import PASSWORD, bearer
from harmony.auth.audit_filter import summarize_body

TOTP = 'JBSWY3DPEHPK3PXP'


@pytest.fixture()
def admin(secured_app):
    from harmony.auth import manager
    token = manager.authenticate('admin', PASSWORD)
    client = secured_app.test_client(use_cookies=False)
    return lambda method, url, **kw: client.open(url, method=method, headers=bearer(token), **kw)


# ── 2FA ──────────────────────────────────────────────────────────────────────

@pytest.fixture()
def user_with_2fa(secured_app):
    from harmony import db
    from harmony.auth import manager
    uid = manager.create_user('avec-2fa', PASSWORD, 'viewer')
    db.save_totp_secret(uid, TOTP)
    yield uid
    db.delete_harmony_user(uid)


def test_user_list_hides_2fa_secrets(admin, user_with_2fa):
    resp = admin('GET', '/api/auth/users')
    assert TOTP not in resp.get_data(as_text=True)
    users = {u['username']: u for u in resp.get_json()}
    assert users['avec-2fa']['has_totp'] is True
    assert users['admin']['has_totp'] is False


def test_login_and_me_hide_2fa_secret(secured_app, user_with_2fa):
    import pyotp
    http = secured_app.test_client(use_cookies=False)
    resp = http.post('/api/auth/login', json={
        'username': 'avec-2fa', 'password': PASSWORD, 'totp_code': pyotp.TOTP(TOTP).now()})
    assert resp.status_code == 200
    me = http.get('/api/auth/me', headers=bearer(resp.get_json()['token']))
    for r in (resp, me):
        assert TOTP not in r.get_data(as_text=True)


def test_public_user_fields_are_a_fixed_list(admin):
    """Liste blanche : une colonne ajoutée en base ne fuit pas d'office."""
    for user in admin('GET', '/api/auth/users').get_json():
        assert set(user) == {'id', 'username', 'role', 'client_id', 'created_at', 'has_totp', 'sso', 'ldap', 'email', 'display_name'}


def test_2fa_setup_builds_qr_code_locally(admin):
    data = admin('GET', '/api/auth/totp/setup').get_json()
    prefix = 'data:image/svg+xml;base64,'
    assert data['qr_image_b64'].startswith(prefix)
    assert b'<svg' in base64.b64decode(data['qr_image_b64'][len(prefix):])
    assert 'qrcode_url' not in data
    assert 'http' not in json.dumps({k: v for k, v in data.items() if k != 'qr_image_b64'})


# ── Journal d'audit ──────────────────────────────────────────────────────────

@pytest.mark.parametrize('field', [
    'password', 'ssh_password', 'token', 'token_secret', 'secret', 'totp_code', 'code',
    'client_secret', 'claude_api_key', 'ssh_key', 'kubeconfig', 'webhook_url', 'extra_vars',
    'script_content', 'content', 'config', 'credentials', 'champ_inconnu',
])
def test_audit_masks_field(field):
    out = summarize_body({'name': 'vm1', field: 'S3CRET'})
    assert 'S3CRET' not in out
    assert field in out
    assert 'vm1' in out


@pytest.mark.parametrize('value', [
    {'password': 'S3CRET'}, ['S3CRET'], 'https://u:S3CRET@host/', 'S3CRET' * 50,
])
def test_audit_masks_risky_values_even_in_known_fields(value):
    assert 'S3CRET' not in summarize_body({'name': value})


@pytest.mark.parametrize('body', [None, [], ['S3CRET'], 'S3CRET', 5])
def test_audit_ignores_non_objects(body):
    assert summarize_body(body) == ''


def test_audit_keeps_useful_fields():
    out = json.loads(summarize_body({'action': 'reboot', 'vmid': 100, 'enabled': True}))
    assert out == {'action': 'reboot', 'vmid': 100, 'enabled': True}


def test_audit_summary_stays_short():
    assert len(summarize_body({f'champ{i}': i for i in range(500)})) <= 200


def test_request_secrets_do_not_reach_the_log(admin):
    from harmony import db
    admin('POST', '/api/credentials', json={
        'name': 'audit-test', 'type': 'ssh', 'secret': 'S3CRET-A', 'ssh_password': 'S3CRET-B'})
    entry = next(e for e in db.load_audit_log() if e['path'] == '/api/credentials')
    assert 'audit-test' in entry['body_summary']
    assert 'S3CRET' not in entry['body_summary']


def test_invalid_unicode_is_still_logged(admin):
    from harmony import db
    admin('POST', '/api/credentials', data=r'{"name": "piege-\ud800"}',
          content_type='application/json')
    assert any('piege-' in e['body_summary'] for e in db.load_audit_log())


# ── Nettoyage des bases existantes ───────────────────────────────────────────

@pytest.fixture()
def old_db(secured_app, tmp_path):
    """Base d'avant le correctif, avec des secrets dans le journal."""
    from harmony.db import store
    previous = store._db_path
    store.init(str(tmp_path))
    path = tmp_path / 'harmony.db'
    with sqlite3.connect(path) as c:
        c.execute('PRAGMA user_version = 0')
        c.executemany(
            "INSERT INTO audit_log (method, path, status, duration_ms, ip, body_summary)"
            " VALUES ('POST', ?, 200, 1, '', ?)", [
                ('/complet', '{"name": "vm1", "ssh_password": "S3CRET-1"}'),
                ('/tronque', '{"name": "vm2", "token_secret": "S3CRET-2", "autre": "xxx'),
                ('/vide', ''),
            ])
    yield store, tmp_path
    store._db_path = previous


def _summaries(path):
    with sqlite3.connect(path) as c:
        return dict(c.execute('SELECT path, body_summary FROM audit_log'))


def test_old_secrets_are_purged_at_startup(old_db):
    store, d = old_db
    assert b'S3CRET' in (d / 'harmony.db').read_bytes()
    store.init(str(d))
    rows = _summaries(d / 'harmony.db')
    assert set(rows) == {'/complet', '/tronque', '/vide'}
    assert 'vm1' in rows['/complet']
    # Y compris dans les pages libérées du fichier
    assert b'S3CRET' not in (d / 'harmony.db').read_bytes()


def test_purge_runs_once(old_db):
    store, d = old_db
    store.init(str(d))
    with sqlite3.connect(d / 'harmony.db') as c:
        c.execute("UPDATE audit_log SET body_summary='temoin' WHERE path='/vide'")
    store.init(str(d))
    assert _summaries(d / 'harmony.db')['/vide'] == 'temoin'


# ── Codes 2FA ────────────────────────────────────────────────────────────────

def test_a_2fa_code_works_only_once(secured_app, user_with_2fa):
    import pyotp
    from harmony.auth import manager
    code = pyotp.TOTP(TOTP).now()
    assert manager.verify_totp(user_with_2fa, code)
    assert not manager.verify_totp(user_with_2fa, code)


def test_a_wrong_2fa_code_is_refused(secured_app, user_with_2fa):
    import pyotp
    from harmony.auth import manager
    good = pyotp.TOTP(TOTP).now()
    assert not manager.verify_totp(user_with_2fa, '000000' if good != '000000' else '111111')
