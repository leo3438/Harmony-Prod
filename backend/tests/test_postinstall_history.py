# -*- coding: utf-8 -*-
"""Historique des scripts post-install, toutes VM confondues."""

import pytest

from harmony import db


def job(jid, cluster, vmid, when, **more):
    db.save_postinstall_job({'id': jid, 'cluster_id': cluster, 'vmid': vmid, 'node': 'n1', 'script_id': 's',
                             'script_name': 'maj', 'method': 'ssh', 'status': 'success',
                             'output': 'SORTIE-LONGUE', 'started_at': when, **more})


@pytest.fixture()
def jobs(client):
    job('a', 'c1', 100, '2026-12-01T10:00')
    job('b', 'c2', 200, '2026-12-03T10:00', status='error', error='x' * 1000)
    job('c', 'c1', 101, '2026-12-02T10:00', status='running')
    yield
    with db.store._lock, db.store._conn() as c:
        c.execute("DELETE FROM postinstall_jobs WHERE id IN ('a', 'b', 'c')")
        c.commit()


def test_history_lists_every_vm_newest_first(client, jobs):
    found = client.get('/api/postinstall/jobs').get_json()['jobs']
    mine = [j for j in found if j['id'] in 'abc']
    assert [j['id'] for j in mine] == ['b', 'c', 'a']
    assert 'output' not in mine[0] and len(mine[0]['error']) == 300  # la sortie se lit à part


def test_history_of_one_cluster(client, jobs):
    found = client.get('/api/postinstall/jobs?cluster_id=c1&limit=1').get_json()['jobs']
    assert [j['id'] for j in found] == ['c']


@pytest.mark.parametrize('limit', ['0', '501', 'x'])
def test_wrong_limit(client, jobs, limit):
    assert client.get(f'/api/postinstall/jobs?limit={limit}').status_code == 400


def test_one_job_keeps_its_output(client, jobs):
    assert client.get('/api/postinstall/jobs/a').get_json()['output'] == 'SORTIE-LONGUE'
    assert client.get('/api/postinstall/jobs/absent').status_code == 404


def test_restart_forgets_running_scripts(client, jobs):
    db.forget_running_postinstall_jobs()
    c = db.get_postinstall_job('c')
    assert c['status'] == 'unknown' and 'redémarré' in c['error']
    assert db.get_postinstall_job('a')['status'] == 'success'
