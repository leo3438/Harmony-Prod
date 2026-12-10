# -*- coding: utf-8 -*-
"""Plans de reprise : enregistrés en entier, et contrôlés pour de vrai."""

import sqlite3
import time

import pytest

from harmony import db
from harmony.proxmox import manager as mgr

CID = 'c-dr'
PLAN = {'name': 'Reprise', 'description': 'd', 'steps': '1. Un\n2. Deux', 'vm_names': 'web, base', 'responsible': 'Alix',
        'priority': 'high', 'rto_minutes': 30, 'rpo_minutes': 60}


class Pve:
    def __init__(self):
        self.vms = [{'type': 'qemu', 'vmid': 1, 'name': 'web'}, {'type': 'lxc', 'vmid': 2, 'name': 'base'}]
        self.backups, self.down, self.storage_down = [], False, False

    def nodes(self):
        return [{'node': 'n1'}]

    def cluster_resources(self, kind=None):
        if self.down:
            raise RuntimeError('injoignable')
        return self.vms

    def get(self, path, params=None):
        if path == '/cluster/resources':
            return self.vms
        if path.endswith('/storage'):
            return [{'storage': 'nas', 'active': 1, 'shared': 1, 'type': 'nfs'}]
        if self.storage_down:
            raise RuntimeError('NAS éteint')
        return self.backups

    def add_backup(self, vmid, minutes, kind='qemu'):
        volid = f'nas:backup/vzdump-{kind}-{vmid}-{minutes}.vma.zst'
        self.backups.append({'volid': volid, 'vmid': vmid, 'ctime': time.time() - minutes * 60})
        return volid


@pytest.fixture()
def pve(client):
    pve = Pve()
    mgr.register(CID, pve)
    yield pve
    mgr.unregister(CID)
    for p in db.list_dr_plans():
        db.delete_dr_plan(p['id'])


@pytest.fixture()
def check(client, pve):
    def check(**changes):
        plan = client.post('/api/dr-plans', json={**PLAN, **changes}).get_json()
        result = client.post(f"/api/dr-plans/{plan['id']}/test").get_json()
        return result, {d['vm']: d['message'] for d in result['test_details']}
    return check


def test_plan_is_saved_in_full(client, pve):
    plan = client.post('/api/dr-plans', json=PLAN).get_json()
    assert {k: plan[k] for k in PLAN} == PLAN
    assert plan['test_result'] is None and plan['last_tested'] is None
    changed = client.put(f"/api/dr-plans/{plan['id']}", json={**plan, 'responsible': 'Sam'}).get_json()
    assert changed['responsible'] == 'Sam' and changed['steps'] == PLAN['steps']
    assert client.get('/api/dr-plans').get_json() == [changed]


@pytest.mark.parametrize('bad', [{'name': ''}, {'name': 5}, {'priority': 'x'}, {'rto_minutes': 0},
                                 {'rpo_minutes': 'a'}, {'rpo_minutes': True}])
def test_bad_plan_is_refused(client, pve, bad):
    assert client.post('/api/dr-plans', json={**PLAN, **bad}).status_code == 400
    assert db.list_dr_plans() == []


def test_unknown_plan(client, pve):
    assert client.put('/api/dr-plans/x', json=PLAN).status_code == 404
    assert client.post('/api/dr-plans/x/test').status_code == 404


def test_check_passes(check, pve):
    pve.add_backup(1, 10)
    pve.add_backup(1, 5000)
    pve.add_backup(2, 20, 'lxc')
    result, messages = check(vm_names='WEB, 2, web')
    assert result['test_result'] == 'pass' and result['last_tested']
    assert messages == {'WEB': 'Sauvegarde il y a 10 min', '2': 'Sauvegarde il y a 20 min',
                        'web': 'Sauvegarde il y a 10 min'}


def test_check_fails_when_the_backup_is_too_old(check, pve):
    pve.add_backup(1, 10)
    pve.add_backup(2, 14 * 60 + 5, 'lxc')
    result, messages = check()
    assert result['test_result'] == 'fail'
    assert messages['base'] == 'Dernière sauvegarde il y a 14 h 05, pour un RPO de 1 h'


def test_check_without_backup(check, pve):
    pve.add_backup(1, 5, 'lxc')  # même numéro, mais d'un conteneur disparu
    result, messages = check()
    assert result['test_result'] == 'fail' and messages['web'] == 'Aucune sauvegarde utilisable'


def test_corrupt_backup_does_not_count(check, pve):
    volid = pve.add_backup(1, 5)
    db.save_backup_verification(CID, volid, 'corrupt', '', 1, '', 1)
    _, messages = check(vm_names='web')
    assert 'Aucune' in messages['web'] and 'corrompue' in messages['web']
    pve.add_backup(1, 30)
    result, messages = check(vm_names='web')
    assert result['test_result'] == 'pass' and 'corrompue' in messages['web']


def test_unknown_or_ambiguous_machine(check, pve):
    pve.vms.append({'type': 'qemu', 'vmid': 3, 'name': 'web'})
    _, messages = check(vm_names='web, partie')
    assert 'Plusieurs' in messages['web'] and 'introuvable' in messages['partie']


def test_broken_storage_or_cluster_is_never_a_success(check, pve):
    pve.storage_down = True
    result, messages = check(vm_names='web')
    assert result['test_result'] == 'fail' and 'NAS éteint' in messages['web']
    pve.down = True
    result, messages = check(vm_names='web')
    assert result['test_result'] == 'fail' and CID in messages['web']


def test_plan_without_machine(client, pve):
    plan = client.post('/api/dr-plans', json={**PLAN, 'vm_names': ' , '}).get_json()
    assert client.post(f"/api/dr-plans/{plan['id']}/test").status_code == 400
    assert db.get_dr_plan(plan['id'])['last_tested'] is None


def test_changing_the_machines_cancels_the_check(client, check, pve):
    pve.add_backup(1, 10)
    plan, _ = check(vm_names='web')
    url = f"/api/dr-plans/{plan['id']}"
    assert client.put(url, json={**plan, 'name': 'Autre'}).get_json()['test_result'] == 'pass'
    after = client.put(url, json={**plan, 'vm_names': 'base'}).get_json()
    assert after['test_result'] is None and after['test_details'] == []


def test_old_plans_are_kept_but_not_their_false_tests(tmp_path, client):
    previous = db.store._db_path
    with sqlite3.connect(tmp_path / 'harmony.db') as c:
        c.execute("CREATE TABLE dr_plans (id TEXT PRIMARY KEY, name TEXT, description TEXT, source_cluster TEXT, "
                  "target_cluster TEXT, vms TEXT, steps TEXT, rto_minutes INTEGER, rpo_minutes INTEGER, "
                  "last_tested TEXT, status TEXT, created_at TEXT)")
        c.execute("INSERT INTO dr_plans VALUES ('a','n','','','','[]',?,60,60,'2026-01-01','tested','2026-01-01')",
                  ('"1. Un\\n2. Deux"',))
    try:
        for _ in range(2):
            db.init(str(tmp_path))
        plan = db.get_dr_plan('a')
        assert plan['steps'] == '1. Un\n2. Deux' and plan['last_tested'] is None and plan['test_details'] == []
    finally:
        db.store._db_path = previous
