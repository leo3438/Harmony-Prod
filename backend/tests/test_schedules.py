# -*- coding: utf-8 -*-
"""Tâches planifiées : ce qu'elles lancent, et quand."""

import re
import sqlite3
import time
from datetime import datetime, timedelta, timezone

import pytest

from harmony import db, freeze
from harmony.events import emitter
from harmony.proxmox import manager as mgr
from harmony.proxmox.client import ProxmoxClient
from harmony.scheduler import runner

URL = '/api/schedules'
TASK = {'name': 'nuit', 'cluster_id': 'cs', 'vmid': 100, 'node': 'n1', 'vm_type': 'qemu',
        'action': 'backup', 'storage': 'nas', 'hour': 2, 'minute': 30, 'days': [0, 1, 2, 3, 4, 5, 6]}


class Pve(ProxmoxClient):
    """Vrai client, dont seul le réseau est remplacé."""

    def __init__(self):
        super().__init__('h', token_id='t', token_secret='s')
        self.posts, self.refuse = [], False

    def _request(self, method, path, params=None, data=None):
        if self.refuse:
            raise RuntimeError('refusé par Proxmox')
        self.posts.append((path, data))
        return 'UPID:x'


@pytest.fixture()
def pve(client):
    fake = Pve()
    mgr.register('cs', fake)
    yield fake
    mgr.unregister('cs')
    for s in db.load_schedules():
        db.delete_schedule(s['id'])


def create(client, **changes):
    r = client.post(URL, json={**TASK, **changes})
    assert r.status_code == 201, r.get_json()
    return r.get_json()['schedule']


def run(client, sid):
    return client.post(f'{URL}/{sid}/run')


def test_backup_goes_to_the_chosen_storage(client, pve, monkeypatch):
    events = []
    monkeypatch.setattr(emitter, 'emit', lambda event, data: events.append(event))
    s = create(client)
    assert s['storage'] == 'nas'
    assert run(client, s['id']).get_json() == {'upid': 'UPID:x'}
    (path, data), = pve.posts
    assert path == '/nodes/n1/vzdump' and (data['vmid'], data['storage']) == (100, 'nas')
    assert events == ['vm.backup']


def test_snapshots_have_a_new_name_each_time(client, pve, monkeypatch):
    s = create(client, action='snapshot', snap_name='nuit')
    run(client, s['id'])
    path, data = pve.posts[0]
    assert path == '/nodes/n1/qemu/100/snapshot'
    assert re.fullmatch(r'nuit-\d{8}-\d{6}', data['snapname'])


def test_other_actions(client, pve):
    run(client, create(client, action='stop')['id'])
    assert pve.posts[0][0] == '/nodes/n1/qemu/100/status/stop'


@pytest.mark.parametrize('change', [
    {'storage': ''}, {'action': 'detruire'}, {'vm_type': 'x'}, {'hour': 24}, {'minute': -1},
    {'days': []}, {'days': [7]}, {'action': 'snapshot', 'snap_name': '1 mauvais nom'},
    {'action': 'snapshot', 'snap_name': 'x' * 25}])
def test_wrong_task_is_refused(client, pve, change):
    assert client.post(URL, json={**TASK, **change}).status_code == 400
    sid = create(client)['id']
    assert client.put(f'{URL}/{sid}', json=change).status_code == 400


def test_failure_is_kept_until_the_next_success(client, pve):
    sid = create(client)['id']
    pve.refuse = True
    r = run(client, sid)
    assert r.status_code == 502 and 'refusé' in r.get_json()['error']
    assert 'refusé' in client.get(URL).get_json()['schedules'][0]['last_error']
    pve.refuse = False
    run(client, sid)
    s, = client.get(URL).get_json()['schedules']
    assert s['last_error'] is None and s['last_run']


def test_old_backup_task_explains_itself(client, pve):
    sid = create(client)['id']
    db.save_schedule({**db.get_schedule(sid), 'storage': None})
    assert 'stockage' in run(client, sid).get_json()['error']


def test_freeze_stops_everything_but_backups(client, pve, monkeypatch):
    def frozen():
        raise freeze.Frozen('gel', 423)
    monkeypatch.setattr(freeze, 'check', frozen)
    assert run(client, create(client, action='stop')['id']).status_code == 423
    assert pve.posts == []
    assert run(client, create(client)['id']).status_code == 200


# ── Heure ───────────────────────────────────────────────────────────────────

@pytest.fixture()
def paris(monkeypatch):
    with monkeypatch.context() as mp:
        mp.setenv('TZ', 'Europe/Paris')
        time.tzset()
        yield
    time.tzset()


def at(text):
    return datetime.fromisoformat(text).replace(tzinfo=timezone.utc)


def launched(pve, after, until):
    runner.check(at(after), at(until))
    return len(pve.posts)


@pytest.mark.parametrize('after,until,count', [
    ('2026-12-10T01:29:50', '2026-12-10T01:30:10', 1),  # 02:30 à Paris, l'hiver
    ('2026-07-10T00:29:50', '2026-07-10T00:30:10', 1),  # l'été
    ('2026-12-10T02:29:50', '2026-12-10T02:30:10', 0),  # 02:30 UTC
    ('2026-12-10T01:30:10', '2026-12-10T01:30:30', 0),  # déjà passé
    ('2026-12-10T01:28:00', '2026-12-10T01:33:00', 1),  # boucle en retard
    ('2026-12-10T01:20:00', '2026-12-10T06:00:00', 0),  # machine en veille
])
def test_runs_once_at_the_local_time(client, pve, paris, after, until, count):
    create(client)
    assert launched(pve, after, until) == count


def test_consecutive_checks_run_once(client, pve, paris):
    create(client)
    t = at('2026-12-10T01:25:07')
    while t < at('2026-12-10T01:35:00'):
        runner.check(t, t + timedelta(seconds=23))
        t += timedelta(seconds=23)
    assert len(pve.posts) == 1


@pytest.mark.parametrize('day,count', [(0, 1), (6, 0), (1, 0)])  # le 13 décembre 2026 est un dimanche
def test_sunday_is_day_zero(client, pve, paris, day, count):
    create(client, days=[day])
    assert launched(pve, '2026-12-13T01:29:50', '2026-12-13T01:30:10') == count


def test_disabled_task_does_not_run(client, pve, paris):
    create(client, enabled=False)
    assert launched(pve, '2026-12-10T01:29:50', '2026-12-10T01:30:10') == 0


def test_one_failure_does_not_stop_the_others(client, pve, paris):
    create(client, cluster_id='absent')
    create(client)
    assert launched(pve, '2026-12-10T01:29:50', '2026-12-10T01:30:10') == 1


def test_old_database_gets_the_new_columns(tmp_path):
    previous = db.store._db_path
    with sqlite3.connect(tmp_path / 'harmony.db') as c:
        c.execute('CREATE TABLE schedules (id TEXT PRIMARY KEY, name TEXT)')
    try:
        db.init(str(tmp_path))
        with sqlite3.connect(db.store._db_path) as c:
            columns = {r[1] for r in c.execute('PRAGMA table_info(schedules)')}
    finally:
        db.store._db_path = previous
    assert {'storage', 'last_error'} <= columns
