"""Changement de son propre mot de passe."""

import uuid

import pytest

from conftest import bearer
from harmony import db
from harmony.auth import manager

OLD, NEW = 'ancien-mot-de-passe', 'nouveau-mot-de-passe'
URL = '/api/auth/change-password'


@pytest.fixture(params=['admin', 'viewer', 'client'])
def account(secured_app, request):
    name = f'u-{uuid.uuid4().hex[:8]}'
    uid = manager.create_user(name, OLD, request.param)
    yield {'id': uid, 'name': name, 'token': manager.open_session(uid)}
    db.delete_harmony_user(uid)


def change(anon, account, current=OLD, new=NEW):
    return anon.post(URL, headers=bearer(account['token']),
                     json={'current_password': current, 'new_password': new})


def login(anon, account, password):
    return anon.post('/api/auth/login',
                     json={'username': account['name'], 'password': password}).status_code


def me(anon, token):
    return anon.get('/api/auth/me', headers=bearer(token)).status_code


def test_every_role_can_change_its_password(anon, account):
    other = manager.open_session(account['id'])
    r = change(anon, account)
    assert r.status_code == 200
    assert login(anon, account, OLD) == 401 and login(anon, account, NEW) == 200
    # Les sessions ouvertes ailleurs (ou volées) sont fermées, la sienne continue
    assert me(anon, other) == 401 and me(anon, account['token']) == 401
    body = r.get_json()
    assert me(anon, body['token']) == 200 and body['user']['username'] == account['name']
    assert 'password_hash' not in body['user']
    assert body['token'] in r.headers['Set-Cookie'] and 'HttpOnly' in r.headers['Set-Cookie']


@pytest.mark.parametrize('current,new', [
    ('faux', NEW), ('', NEW), (None, NEW), (OLD, 'court'), (OLD, ''), (OLD, None), (OLD, OLD),
    (OLD, ['x'])])
def test_refusals_change_nothing(anon, account, current, new):
    r = change(anon, account, current, new)
    # Jamais 401 ni 403 : l'interface y verrait une session expirée ou un manque de droits
    assert r.status_code == 400 and r.get_json()['error']
    assert me(anon, account['token']) == 200 and login(anon, account, OLD) == 200


def test_other_accounts_are_untouched(anon, account):
    uid = manager.create_user(f'v-{uuid.uuid4().hex[:8]}', OLD, 'viewer')
    token = manager.open_session(uid)
    change(anon, account)
    assert me(anon, token) == 200
    db.delete_harmony_user(uid)


def test_requires_a_session(anon):
    assert anon.post(URL, json={'current_password': OLD, 'new_password': NEW}).status_code == 401


def test_passwords_stay_out_of_the_audit_log(anon, account):
    change(anon, account)
    with db.store._conn() as c:
        rows = c.execute('SELECT body_summary FROM audit_log WHERE path=?', (URL,)).fetchall()
    text = str([dict(r) for r in rows])
    assert rows and OLD not in text and NEW not in text


def test_refusal_names_the_field_to_fix(anon, account):
    assert change(anon, account, current='faux').get_json()['field'] == 'current_password'
    assert change(anon, account, new='court').get_json()['field'] == 'new_password'
