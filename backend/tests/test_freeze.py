# -*- coding: utf-8 -*-
"""Gel des changements : ce qu'il bloque, quand, et dans le doute."""

from datetime import datetime, timedelta, timezone

import pytest

from conftest import PASSWORD, bearer
from harmony import db, freeze
from harmony.proxmox import manager as mgr

ACTION = '/api/clusters/cf/vms/qemu/100/action'
BODY = {'action': 'start', 'node': 'n1'}


class Pve:
    def __init__(self):
        self.calls = []

    def get_type(self):
        return 'proxmox'

    def vm_action(self, *args):
        self.calls.append(args)
        return 'UPID:x'


@pytest.fixture()
def pve():
    fake = Pve()
    mgr.register('cf', fake)
    yield fake
    mgr.unregister('cf')


@pytest.fixture()
def admin(secured_app):
    from harmony.auth import manager
    token = manager.authenticate('admin', PASSWORD)
    client = secured_app.test_client(use_cookies=False)
    yield lambda method, url, **kw: client.open(url, method=method, headers=bearer(token), **kw)
    for f in db.list_change_freezes():
        db.delete_change_freeze(f['id'])


def utc(hours):
    return (datetime.now(timezone.utc) + timedelta(hours=hours)).strftime('%Y-%m-%dT%H:%M')


def add(admin, severity='hard', start=-1, end=1):
    return admin('POST', '/api/change-freeze', json={
        'title': 'Noël', 'start_dt': utc(start), 'end_dt': utc(end), 'severity': severity})


def test_hard_freeze_blocks(admin, pve):
    assert add(admin).status_code == 201
    r = admin('POST', ACTION, json=BODY)
    assert r.status_code == 423 and 'Noël' in r.get_json()['error']
    assert pve.calls == []


def test_soft_freeze_does_not_hide_a_hard_one(admin, pve):
    add(admin, 'soft')
    add(admin, 'hard')
    add(admin, 'soft')
    assert admin('POST', ACTION, json=BODY).status_code == 423


@pytest.mark.parametrize('severity,start,end', [('soft', -1, 1), ('hard', -3, -2), ('hard', 1, 2)])
def test_other_freezes_do_not_block(admin, pve, severity, start, end):
    add(admin, severity, start, end)
    assert admin('POST', ACTION, json=BODY).status_code == 200
    assert pve.calls


@pytest.mark.parametrize('broken', [
    lambda: 1 / 0, lambda: {'title': 'x', 'end_dt': '2099-01-01T00:00'},
    lambda: {'title': 'x', 'severity': 'hard', 'end_dt': 'abîmé'}])
def test_unreadable_freeze_blocks(admin, pve, monkeypatch, broken):
    monkeypatch.setattr(db, 'get_active_freeze', broken)
    r = admin('POST', ACTION, json=BODY)
    assert r.status_code == 503 and 'prudence' in r.get_json()['error']
    assert pve.calls == []


def test_anonymous_learns_nothing(admin, anon):
    add(admin)
    assert anon.post(ACTION, json=BODY).status_code == 401


def test_freeze_can_be_lifted(admin, pve):
    fid = add(admin).get_json()['id']
    assert admin('DELETE', f'/api/change-freeze/{fid}').status_code == 200
    assert admin('POST', ACTION, json=BODY).status_code == 200


@pytest.mark.parametrize('change', [
    {'end_dt': '2020-01-01T00:00'}, {'start_dt': 'demain'}, {'severity': 'dur'},
    {'end_dt': '2099-01-01T00:00+01:00'}])
def test_wrong_freeze_is_refused(admin, change):
    body = {'title': 'x', 'start_dt': '2026-01-01T00:00', 'end_dt': '2099-01-01T00:00', **change}
    assert admin('POST', '/api/change-freeze', json=body).status_code == 400


@pytest.mark.parametrize('endpoint', [
    'actions.vm_action', 'bulk.bulk_action', 'clone.clone_vm', 'snapshots.rollback_snapshot',
    'live_migration.migrate', 'vmconfig.update_config', 'disks.resize_disk', 'postinstall.run_postinstall',
    'vm_yaml.import_yaml', *sorted(freeze.ALSO_BLOCKED)])
def test_everything_that_changes_a_vm_is_blocked(secured_app, endpoint):
    rule, = secured_app.url_map.iter_rules(endpoint)
    method, = rule.methods - {'OPTIONS'}
    assert freeze.blocks(endpoint, rule.rule, method)


@pytest.mark.parametrize('endpoint', sorted(freeze.ALLOWED))
def test_allowed_routes_exist(secured_app, endpoint):
    rule, = secured_app.url_map.iter_rules(endpoint)
    method, = rule.methods - {'OPTIONS'}
    assert not freeze.blocks(endpoint, rule.rule, method)


def test_reading_is_never_blocked():
    assert not freeze.blocks('nodes.list_vms', '/api/clusters/<c>/vms/x', 'GET')
