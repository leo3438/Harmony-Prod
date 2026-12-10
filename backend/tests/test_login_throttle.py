# -*- coding: utf-8 -*-
"""Limite des tentatives de connexion."""

import pyotp
import pytest

from conftest import PASSWORD, bearer
from harmony import db
from harmony.auth import manager
from harmony.auth.throttle import PER_ACCOUNT, PER_ADDRESS, WINDOW, Throttle, throttle


def login(client, name='admin', password='faux', ip='10.0.0.1', **extra):
    return client.post('/api/auth/login', json={'username': name, 'password': password, **extra},
                       environ_base={'REMOTE_ADDR': ip})


def test_blocks_even_the_right_password_after_five_failures(anon):
    assert [login(anon).status_code for _ in range(6)] == [401] * 5 + [429]
    r = login(anon, password=PASSWORD)
    assert r.status_code == 429
    assert 0 < int(r.headers['Retry-After']) <= WINDOW
    assert 'Trop de tentatives' in r.get_json()['error']


def test_neither_other_people_nor_other_accounts_are_blocked(anon):
    for _ in range(6):
        login(anon)
    assert login(anon, password=PASSWORD, ip='10.0.0.2').status_code == 200
    assert login(anon, name='autre').status_code == 401


def test_success_clears_the_failures(anon):
    for _ in range(3):
        for _ in range(4):
            login(anon)
        assert login(anon, password=PASSWORD).status_code == 200


def test_unknown_accounts_look_the_same(anon):
    assert [login(anon, name='fantome').status_code for _ in range(6)] == [401] * 5 + [429]


def test_one_address_cannot_try_every_account(anon):
    codes = [login(anon, name=f'u{i}').status_code for i in range(PER_ADDRESS + 1)]
    assert codes == [401] * PER_ADDRESS + [429]


def test_one_account_cannot_be_tried_from_every_address():
    t = Throttle()
    assert not any(t.start(f'10.1.0.{i}', 'admin') for i in range(PER_ACCOUNT))
    assert t.start('10.2.0.1', 'admin')


def test_ipv6_neighbours_count_as_one():
    t = Throttle()
    for i in range(5):
        t.start(f'2001:db8::{i + 1}', 'admin')
    assert t.start('2001:db8::ffff', 'admin')
    assert not t.start('2001:db8:1::1', 'admin')


def test_unblocks_after_the_window_and_forgets():
    now = [0.0]
    t = Throttle(clock=lambda: now[0])
    for _ in range(5):
        t.start('ip', 'admin')
    assert t.start('ip', 'admin') == WINDOW
    now[0] = WINDOW + 1
    assert t.start('ip', 'autre') == 0
    assert len(t._failures) == 3  # les anciens échecs ne restent pas en mémoire


def test_second_factor_is_limited_but_asking_for_it_is_not(anon):
    uid, secret = manager.create_user('avec-2fa', PASSWORD), pyotp.random_base32()
    db.save_totp_secret(uid, secret)
    for _ in range(8):
        r = login(anon, 'avec-2fa', PASSWORD)
        assert r.status_code == 401 and r.get_json()['totp_required']
    good = pyotp.TOTP(secret).now()
    bad = str((int(good) + 500_000) % 1_000_000).zfill(6)
    assert [login(anon, 'avec-2fa', PASSWORD, totp_code=bad).status_code for _ in range(6)] == [401] * 5 + [429]
    throttle.reset()
    assert login(anon, 'avec-2fa', PASSWORD, totp_code=good).status_code == 200


def test_current_password_cannot_be_guessed(anon):
    manager.create_user('vole', PASSWORD)
    token = manager.authenticate('vole', PASSWORD)

    def change(current, new='un-nouveau-mot-de-passe'):
        return anon.post('/api/auth/change-password', headers=bearer(token),
                         json={'current_password': current, 'new_password': new}).status_code
    # Un nouveau mot de passe trop court n'est pas une tentative
    assert [change(PASSWORD, 'court') for _ in range(8)] == [400] * 8
    assert [change('faux') for _ in range(6)] == [400] * 5 + [429]
    assert change(PASSWORD) == 429


@pytest.mark.parametrize('trusted', [False, True])
def test_proxy_header_is_trusted_only_when_configured(anon, monkeypatch, trusted):
    monkeypatch.setenv('HARMONY_TRUST_PROXY', str(trusted))
    codes = [anon.post('/api/auth/login', json={'username': 'admin', 'password': 'faux'},
                       headers={'X-Real-IP': f'10.9.0.{i}'}).status_code for i in range(6)]
    assert codes[-1] == (401 if trusted else 429)


@pytest.mark.parametrize('trusted,expected', [(False, '127.0.0.1'), (True, '10.9.0.1')])
def test_audit_log_shows_the_visitor(anon, monkeypatch, trusted, expected):
    from harmony import db
    monkeypatch.setenv('HARMONY_TRUST_PROXY', str(trusted))
    db.clear_audit_log()
    anon.post('/api/auth/logout', headers={'X-Real-IP': '10.9.0.1'})
    assert db.load_audit_log(limit=1)[0]['ip'] == expected
