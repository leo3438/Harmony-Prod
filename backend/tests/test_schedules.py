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
from harmony.scheduler import runner, tasks

URL = '/api/schedules'
TASK = {'name': 'nuit', 'cluster_id': 'cs', 'vmid': 100, 'node': 'n1', 'vm_type': 'qemu',
        'action': 'backup', 'storage': 'nas', 'hour': 2, 'minute': 30, 'days': [0, 1, 2, 3, 4, 5, 6]}


class Pve(ProxmoxClient):
    """Vrai client, dont seul le réseau est remplacé."""

    def __init__(self):
        super().__init__('h', token_id='t', token_secret='s')
        self.posts, self.refuse = [], False
        self.exitstatus, self.snapshots, self.deleted = 'OK', [], []

    def _request(self, method, path, params=None, data=None):
        if self.refuse:
            raise RuntimeError('refusé par Proxmox')
        if method == 'GET' and path.endswith('/status'):
            return {'status': 'stopped', 'exitstatus': self.exitstatus}
        if method == 'GET' and path.endswith('/snapshot'):
            return self.snapshots
        if method == 'DELETE':
            self.deleted.append(path.rsplit('/', 1)[1])
            return 'UPID:del'
        self.posts.append((path, data))
        return 'UPID:x'


@pytest.fixture()
def pve(client, monkeypatch):
    # Le suivi de la tâche, d'habitude en arrière-plan, se fait ici tout de suite
    monkeypatch.setattr(tasks, '_background', lambda target, *args: target(*args))
    monkeypatch.setattr(tasks, 'POLL', 0)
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


def status(client):
    s, = client.get(URL).get_json()['schedules']
    return s['last_status'], s['last_error']


def test_result_is_the_one_of_proxmox(client, pve):
    sid = create(client)['id']
    run(client, sid)
    assert status(client) == ('ok', None)
    pve.exitstatus = 'job errors'
    assert run(client, sid).status_code == 200  # lancée : l'échec vient après
    assert status(client) == ('error', 'Proxmox : job errors')


def test_warnings_are_not_a_failure(client, pve):
    pve.exitstatus = 'WARNINGS: 1'
    run(client, create(client)['id'])
    assert status(client) == ('ok', None)


def test_task_is_followed_in_the_background(client, monkeypatch):
    started = []
    monkeypatch.setattr(tasks, '_background', lambda target, *args: started.append(target))
    fake = Pve()
    mgr.register('cs', fake)
    try:
        run(client, create(client)['id'])
        assert started == [tasks.follow] and status(client) == ('running', None)
    finally:
        mgr.unregister('cs')
        for s in db.load_schedules():
            db.delete_schedule(s['id'])


def test_restart_forgets_the_running_tasks(client, pve):
    sid = create(client)['id']
    db.update_schedule_last_run(sid, 'x', 'running')
    db.forget_running_schedules()
    state, error = status(client)
    assert state == 'unknown' and 'redémarré' in error


def snap(name, when):
    return {'name': name, 'snaptime': when}


def test_only_the_last_snapshots_of_the_task_are_kept(client, pve):
    s = create(client, action='snapshot', snap_name='nuit', keep_last=2)
    pve.snapshots = [snap('nuit-20261201-020000', 1), snap('nuit-20261203-020000', 3),
                     snap('nuit-20261202-020000', 2), snap('nuit-20261204-020000', 4),
                     snap('avant-maj', 0), snap('nuitee-20261201-020000', 0),
                     snap('nuit-manuel', 0), {'name': 'current'}]
    run(client, s['id'])
    assert pve.deleted == ['nuit-20261201-020000', 'nuit-20261202-020000']
    assert status(client) == ('ok', None)


def test_snapshots_are_limited_by_default(client, pve):
    assert create(client, action='snapshot')['keep_last'] == 7
    assert create(client)['keep_last'] is None  # une sauvegarde n'est pas un snapshot


def test_rotation_failure_is_shown(client, pve, monkeypatch):
    s = create(client, action='snapshot', snap_name='nuit', keep_last=1)
    pve.snapshots = [snap('nuit-20261201-020000', 1), snap('nuit-20261202-020000', 2)]
    monkeypatch.setattr(Pve, 'vm_snapshot_delete', lambda *a: (_ for _ in ()).throw(RuntimeError('verrou')))
    run(client, s['id'])
    state, error = status(client)
    assert state == 'error' and 'anciens restent' in error and 'verrou' in error


def test_failed_snapshot_deletes_nothing(client, pve):
    s = create(client, action='snapshot', snap_name='nuit', keep_last=1)
    pve.snapshots = [snap('nuit-20261201-020000', 1), snap('nuit-20261202-020000', 2)]
    pve.exitstatus = 'snapshot failed'
    run(client, s['id'])
    assert pve.deleted == [] and status(client)[0] == 'error'


@pytest.mark.parametrize('keep', [0, 101, 'x', True, 2.5])
def test_wrong_number_to_keep_is_refused(client, pve, keep):
    assert client.post(URL, json={**TASK, 'action': 'snapshot', 'keep_last': keep}).status_code == 400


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
    assert {'storage', 'last_error', 'last_status', 'keep_last'} <= columns
