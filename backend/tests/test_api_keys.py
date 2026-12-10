# -*- coding: utf-8 -*-
"""Clés d'API : ce qu'elles ouvrent, et quand elles cessent de marcher."""

import sqlite3

import pytest

from conftest import PASSWORD, bearer
from harmony import db
from harmony.auth import manager

URL = '/api/auth/api-keys'


@pytest.fixture()
def admin(secured_app):
    uid = manager.create_user('auteur', PASSWORD, 'admin')
    yield {'id': uid, 'headers': bearer(manager.open_session(uid))}
    db.delete_harmony_user(uid)
    for key in db.list_api_keys():
        db.revoke_api_key(key['id'])


@pytest.fixture()
def make(anon, admin):
    def make(role='admin', **body):
        r = anon.post(URL, headers=admin['headers'], json={'name': 'essai', 'role': role, **body})
        assert r.status_code == 201
        return r.get_json()
    return make


def get(anon, secret, path='/api/clusters'):
    return anon.get(path, headers=bearer(secret)).status_code


def test_key_opens_the_api(anon, make):
    assert get(anon, make()['key_secret']) == 200


@pytest.mark.parametrize('alter', [lambda s: s + 'x', lambda s: s[:-1], lambda s: 'harmony_', lambda s: s.upper()])
def test_wrong_key_is_refused(anon, make, alter):
    assert get(anon, alter(make()['key_secret'])) == 401


def test_secret_is_shown_once_and_never_stored(anon, admin, make):
    secret = make()['key_secret']
    listing = anon.get(URL, headers=admin['headers']).get_data(as_text=True)
    assert secret not in listing and 'hash' not in listing
    with open(db.store._db_path, 'rb') as f:
        assert secret.encode() not in f.read()


def test_read_only_key_cannot_write(anon, make):
    headers = bearer(make('viewer')['key_secret'])
    assert anon.get('/api/clusters', headers=headers).status_code == 200
    assert anon.post('/api/clusters', headers=headers, json={}).status_code == 403
    assert anon.get('/api/credentials', headers=headers).status_code == 403


@pytest.mark.parametrize('method,path', [
    ('GET', '/api/auth/users'), ('POST', '/api/auth/users'), ('POST', URL), ('GET', URL), ('DELETE', f'{URL}/x'),
    ('POST', '/api/auth/change-password'), ('PUT', '/api/auth/oidc/config'), ('POST', '/api/trusted-servers/forget'),
])
def test_stolen_key_cannot_settle_in(anon, make, method, path):
    assert anon.open(path, method=method, headers=bearer(make()['key_secret']), json={}).status_code == 403


def test_key_is_not_accepted_as_a_cookie(secured_app, make):
    browser = secured_app.test_client()
    browser.set_cookie('harmony_session', make()['key_secret'])
    assert browser.get('/api/clusters').status_code == 401


def test_revoked(anon, admin, make):
    key = make()
    assert anon.delete(f'{URL}/{key["id"]}', headers=admin['headers']).status_code == 200
    assert get(anon, key['key_secret']) == 401


def test_expired(anon, make):
    key = make(days=1)
    assert get(anon, key['key_secret']) == 200
    with sqlite3.connect(db.store._db_path) as c:
        c.execute("UPDATE access_keys SET expires_at='2020-01-01T00:00:00+00:00' WHERE id=?", (key['id'],))
    assert get(anon, key['key_secret']) == 401
    assert [k['active'] for k in db.list_api_keys()] == [False]


@pytest.mark.parametrize('leave', [db.delete_harmony_user, lambda uid: db.set_user_role(uid, 'viewer')])
def test_dies_with_the_rights_of_its_author(anon, admin, make, leave):
    secret = make()['key_secret']
    leave(admin['id'])
    assert get(anon, secret) == 401


def test_last_use_is_recorded(anon, make):
    secret = make()['key_secret']
    assert db.list_api_keys()[0]['last_used'] is None
    get(anon, secret)
    assert db.list_api_keys()[0]['last_used']


@pytest.mark.parametrize('body', [
    {'name': ''}, {'name': None}, {'name': 5}, {'role': 'client'}, {'role': None}, {'role': ['admin']},
    {'days': 0}, {'days': -1}, {'days': '30'}, {'days': True}, {'days': 10 ** 9},
])
def test_invalid_key_is_refused(anon, admin, body):
    r = anon.post(URL, headers=admin['headers'], json={'name': 'x', 'role': 'viewer', **body})
    assert r.status_code == 400 and db.list_api_keys() == []


def test_only_admins_manage_keys(anon, secured_app):
    headers = bearer(manager.open_session(manager.create_user('simple', PASSWORD, 'viewer')))
    assert anon.get(URL, headers=headers).status_code == 403
    assert anon.post(URL, headers=headers, json={'name': 'x', 'role': 'viewer'}).status_code == 403
