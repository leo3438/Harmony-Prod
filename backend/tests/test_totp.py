# -*- coding: utf-8 -*-
"""2FA : activer ou couper demande le mot de passe."""

import uuid

import pyotp
import pytest

from conftest import PASSWORD, bearer
from harmony import db
from harmony.auth import manager


@pytest.fixture(params=['admin', 'viewer', 'client'])
def account(secured_app, request):
    name = f'u-{uuid.uuid4().hex[:8]}'
    uid = manager.create_user(name, PASSWORD, request.param)
    yield uid, bearer(manager.open_session(uid))
    db.delete_harmony_user(uid)


def enable(anon, headers, secret, **body):
    return anon.post('/api/auth/totp/confirm', headers=headers,
                     json={'secret': secret, 'code': pyotp.TOTP(secret).now(), **body})


def disable(anon, headers, **body):
    return anon.post('/api/auth/totp/disable', headers=headers, json=body)


def test_password_is_enough_to_enable_then_disable(anon, account):
    uid, headers = account
    secret = pyotp.random_base32()
    assert enable(anon, headers, secret, password=PASSWORD).status_code == 200
    assert db.get_totp_secret(uid) == secret
    assert disable(anon, headers, password=PASSWORD).status_code == 200
    assert not manager.has_totp(uid)


@pytest.mark.parametrize('body', [{}, {'password': 'faux'}, {'password': None}, {'password': 12}])
def test_stolen_session_can_do_neither(anon, account, body):
    uid, headers = account
    secret = pyotp.random_base32()
    assert enable(anon, headers, secret, **body).status_code == 400
    assert not manager.has_totp(uid)
    db.save_totp_secret(uid, secret)
    assert enable(anon, headers, pyotp.random_base32(), **body).status_code == 400
    assert disable(anon, headers, **body).status_code == 400
    assert db.get_totp_secret(uid) == secret


def test_password_cannot_be_guessed_there(anon, account):
    _, headers = account
    codes = [disable(anon, headers, password='faux').status_code for _ in range(6)]
    assert codes == [400] * 5 + [429]


def test_old_ways_to_disable_are_gone(anon, account):
    uid, headers = account
    db.save_totp_secret(uid, pyotp.random_base32())
    for path in ('/api/auth/totp', '/api/auth/totp/disable'):
        assert anon.delete(path, headers=headers).status_code in (404, 405)
    assert manager.has_totp(uid)
