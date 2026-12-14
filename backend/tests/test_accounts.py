# -*- coding: utf-8 -*-
"""Gestion des comptes Harmony, et protection du dernier admin."""

import threading
import uuid

import pytest

from conftest import PASSWORD, bearer
from harmony import db
from harmony.auth import manager

NEW = 'un-tout-nouveau-mot-de-passe'


@pytest.fixture()
def clean(secured_app):
    """Seul « admin » existe au début de chaque test."""
    yield
    for u in db.load_harmony_users():
        if u['username'] != 'admin':
            db.delete_harmony_user(u['id'])


@pytest.fixture()
def call(clean, anon):
    headers = bearer(manager.authenticate('admin', PASSWORD))
    return lambda method, path='', **kw: anon.open(f'/api/auth/users{path}', method=method, headers=headers, **kw)


def add(role='viewer', sso=False):
    uid = manager.create_user(f'u-{uuid.uuid4().hex[:8]}', PASSWORD, role)
    if sso:
        db.link_sso_user('https://idp.test', uid, uid)
    return uid


def admin_id():
    return db.get_harmony_user_by_username('admin')['id']


def role_of(uid):
    return db.get_harmony_user(uid)['role']


# ── Dernier admin ────────────────────────────────────────────────────────────

ATTACKS = [('DELETE', None), ('PATCH', {'role': 'viewer'})]


@pytest.mark.parametrize('method,body', ATTACKS)
@pytest.mark.parametrize('others', [[], ['viewer'], ['sso']])
def test_last_admin_is_protected(clean, anon, monkeypatch, method, body, others):
    """Sans authentification, aucun compte n'est « le sien » : la base protège quand même."""
    monkeypatch.setenv('HARMONY_AUTH_ENABLED', 'false')
    for kind in others:
        add('admin' if kind == 'sso' else kind, sso=kind == 'sso')
    r = anon.open(f'/api/auth/users/{admin_id()}', method=method, json=body)
    assert r.status_code == 409
    assert role_of(admin_id()) == 'admin'
    assert manager.authenticate('admin', PASSWORD)


@pytest.mark.parametrize('method,body', ATTACKS)
def test_an_admin_who_is_not_the_last_can_go(call, method, body):
    uid = add('admin')
    assert call(method, f'/{uid}', json=body).status_code == 200


def test_two_admins_cannot_remove_each_other_at_once(clean):
    ids = [add('admin') for _ in range(8)] + [admin_id()]
    failures = []

    def remove(uid):
        try:
            db.set_user_role(uid, 'viewer')
        except db.LastAdmin:
            failures.append(uid)
    threads = [threading.Thread(target=remove, args=(uid,)) for uid in ids]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len(failures) == 1 and role_of(failures[0]) == 'admin'
    user = db.get_harmony_user(admin_id())
    db.save_harmony_user(user['id'], user['username'], user['password_hash'], 'admin')


@pytest.mark.parametrize('method,path,body', [
    ('DELETE', '', None), ('PATCH', '', {'role': 'viewer'}),
    ('POST', '/password', {'password': NEW}), ('DELETE', '/totp', None),
])
def test_nobody_acts_on_their_own_account(call, method, path, body):
    add('admin')
    assert call(method, f'/{admin_id()}{path}', json=body).status_code == 400
    assert role_of(admin_id()) == 'admin'
    assert manager.authenticate('admin', PASSWORD)


# ── Rôle ─────────────────────────────────────────────────────────────────────

@pytest.mark.parametrize('sso', [False, True])
def test_role_change_applies_and_closes_sessions(call, anon, sso):
    uid = add(sso=sso)
    token = manager.open_session(uid)
    assert call('PATCH', f'/{uid}', json={'role': 'admin'}).get_json()['role'] == 'admin'
    assert role_of(uid) == 'admin'
    assert anon.get('/api/auth/me', headers=bearer(token)).status_code == 401


@pytest.mark.parametrize('role', [None, '', 'client', 'root', 5, ['admin']])
def test_invalid_role_is_refused(call, role):
    uid = add()
    assert call('PATCH', f'/{uid}', json={'role': role}).status_code == 400
    assert role_of(uid) == 'viewer'


def test_client_account_cannot_become_admin(call):
    uid = add('client')
    assert call('PATCH', f'/{uid}', json={'role': 'admin'}).status_code == 400
    assert role_of(uid) == 'client'


# ── Mot de passe et 2FA ──────────────────────────────────────────────────────

def test_password_reset_closes_sessions(call, anon):
    uid = add()
    name, token = db.get_harmony_user(uid)['username'], manager.open_session(uid)
    assert call('POST', f'/{uid}/password', json={'password': NEW}).status_code == 200
    assert anon.get('/api/auth/me', headers=bearer(token)).status_code == 401
    assert manager.authenticate(name, NEW) and not manager.authenticate(name, PASSWORD)


@pytest.mark.parametrize('password', [None, '', 'court', 'changeme', 12])
def test_weak_password_is_refused(call, password):
    uid = add()
    assert call('POST', f'/{uid}/password', json={'password': password}).status_code == 400
    assert call('POST', json={'username': 'faible', 'password': password}).status_code == 400
    assert manager.authenticate(db.get_harmony_user(uid)['username'], PASSWORD)
    assert db.get_harmony_user_by_username('faible') is None


def test_sso_account_gets_no_password(call):
    assert call('POST', f'/{add(sso=True)}/password', json={'password': NEW}).status_code == 400


def test_lost_phone(call):
    uid = add()
    db.save_totp_secret(uid, 'SECRET')
    assert call('DELETE', f'/{uid}/totp').status_code == 200
    assert not manager.has_totp(uid)


# ── Divers ───────────────────────────────────────────────────────────────────

def test_list_tells_sso_accounts_apart(call):
    local, sso = add(), add(sso=True)
    accounts = {u['id']: u['sso'] for u in call('GET').get_json()}
    assert accounts[sso] is True and accounts[local] is False


def test_deleting_forgets_everything(call, anon):
    uid = add(sso=True)
    token = manager.open_session(uid)
    assert call('DELETE', f'/{uid}').status_code == 200
    assert db.get_harmony_session(token) is None
    assert uid not in db.sso_user_ids()


@pytest.mark.parametrize('method,path', [('DELETE', ''), ('PATCH', ''), ('POST', '/password'), ('DELETE', '/totp')])
def test_unknown_account(call, method, path):
    assert call(method, f'/absent{path}', json={'role': 'admin'}).status_code == 404


@pytest.mark.parametrize('role', ['viewer', 'client'])
@pytest.mark.parametrize('method,path', [('DELETE', ''), ('PATCH', ''), ('POST', '/password'), ('DELETE', '/totp')])
def test_only_admins(clean, anon, role, method, path):
    headers = bearer(manager.open_session(add(role)))
    target = add()
    assert anon.open(f'/api/auth/users/{target}{path}', method=method, headers=headers,
                     json={'role': 'admin', 'password': NEW}).status_code == 403
    assert role_of(target) == 'viewer'


# ── Profil ───────────────────────────────────────────────────────────────────

def me(anon, uid, **body):
    headers = bearer(manager.open_session(uid))
    return anon.patch('/api/auth/me', headers=headers, json=body)


def test_profile_is_saved_and_shown(clean, anon):
    uid = add()
    r = me(anon, uid, username='marie.d', display_name='Marie D.', email='marie@exemple.fr')
    assert r.status_code == 200
    user = r.get_json()['user']
    assert (user['username'], user['display_name'], user['email']) == ('marie.d', 'Marie D.', 'marie@exemple.fr')
    assert 'password_hash' not in user and user['external'] is False
    assert manager.authenticate('marie.d', PASSWORD)  # se connecte sous le nouveau nom


def test_profile_refuses_a_taken_name(clean, anon):
    assert me(anon, add(), username='admin').status_code == 409


@pytest.mark.parametrize('body', [{'username': ''}, {'username': 'a b'}, {'username': '-x'},
                                  {'email': 'pas-un-mail'}, {'display_name': 'x' * 81}, {'email': 5}])
def test_profile_refuses_bad_values(clean, anon, body):
    uid = add()
    before = db.get_harmony_user(uid)
    assert me(anon, uid, **body).status_code == 400
    assert db.get_harmony_user(uid)['username'] == before['username']


def test_directory_account_keeps_its_name(clean, anon):
    uid = add(sso=True)
    assert me(anon, uid, username='autre-nom').status_code == 400
    assert me(anon, uid, email='sso@exemple.fr').status_code == 200


def test_profile_needs_a_session(anon):
    assert anon.patch('/api/auth/me', json={'email': 'a@b.fr'}).status_code == 401
