# -*- coding: utf-8 -*-
"""Mise à jour en chaîne : elle agit vraiment, et s'arrête à la première erreur."""

import threading
import time

import pytest

from harmony.api import rolling_update as ru
from harmony.proxmox import manager as mgr

URL = '/api/clusters/cu/rolling-update'


class Pve:
    def __init__(self):
        self.calls, self.fail, self.stopped = [], set(), set()
        self.exit, self.uptime, self.gate = 'OK', 0, None
        self.exec = {'exited': 1, 'exitcode': 0, 'out-data': 'fait'}
        self.active = self.peak = 0

    def get_type(self):
        return 'proxmox'

    def vms(self):
        return [{'vmid': i, 'name': f'vm{i}', 'node': 'n1', 'type': 'lxc' if i == 200 else 'qemu',
                 'status': 'stopped' if i in self.stopped else 'running'}
                for i in (100, 101, 102, 103, 200)]

    def _act(self, *call):
        self.calls.append(call)
        self.active += 1
        self.peak = max(self.peak, self.active)
        if self.gate:
            self.gate.wait(5)
        time.sleep(0.02)
        self.active -= 1
        if call[1] in self.fail:
            raise RuntimeError('refusé')
        return 'UPID:x'

    def vm_action(self, node, vm_type, vmid, action):
        return self._act(action, vmid, vm_type)

    def vm_snapshot_create(self, node, vm_type, vmid, name):
        return self._act('snapshot', vmid, name)

    def task_status(self, node, upid):
        return {'status': 'stopped', 'exitstatus': self.exit}

    def qemu_status(self, node, vmid):
        return {'status': 'running', 'uptime': self.uptime}

    lxc_status = qemu_status

    def post(self, path, data):
        self.calls.append((path, data['command']))
        return {'pid': 5}

    def get(self, path, params):
        return self.exec


@pytest.fixture()
def pve(monkeypatch):
    fake = Pve()
    mgr.register('cu', fake)
    monkeypatch.setattr(ru, 'POLL', 0.01)
    monkeypatch.setattr(ru, '_sessions', {})
    yield fake
    mgr.unregister('cu')


def start(client, *vmids, **kw):
    return client.post(URL, json={'vm_list': [{'vmid': v} for v in vmids], 'action': 'reboot',
                                  'pause_seconds': 0, **kw})


def finish(client):
    for _ in range(400):
        s = client.get(URL).get_json()
        if s['ended_at']:
            return s
        time.sleep(0.01)
    pytest.fail('session jamais terminée')


def run(client, *vmids, **kw):
    assert start(client, *vmids, **kw).status_code == 201
    return finish(client)


def statuses(session):
    return [v['status'] for v in session['vms']]


def test_really_reboots(client, pve):
    s = run(client, 100, 200)
    assert pve.calls == [('reboot', 100, 'qemu'), ('reboot', 200, 'lxc')]
    assert s['status'] == 'done' and statuses(s) == ['done', 'done']


def test_snapshot(client, pve):
    pve.stopped.add(100)
    s = run(client, 100, action='snapshot')
    assert pve.calls[0][:2] == ('snapshot', 100) and statuses(s) == ['done']


def test_stops_at_first_error(client, pve):
    pve.fail.add(101)
    s = run(client, 100, 101, 102)
    assert [c[1] for c in pve.calls] == [100, 101]
    assert s['status'] == 'failed' and statuses(s) == ['done', 'error', 'skipped']
    assert s['vms'][1]['message'] == 'refusé'


def test_failed_task_is_an_error(client, pve):
    pve.exit = 'VM quit/powerdown failed'
    s = run(client, 100)
    assert s['status'] == 'failed' and 'powerdown' in s['vms'][0]['message']


def test_vm_that_does_not_come_back_is_an_error(client, pve, monkeypatch):
    monkeypatch.setattr(ru, 'BOOT_MAX', 0.05)
    pve.uptime = 99999
    assert statuses(run(client, 100)) == ['error']


def test_stopped_vm_is_left_alone(client, pve):
    pve.stopped.add(100)
    s = run(client, 100, 101)
    assert statuses(s) == ['skipped', 'done'] and s['status'] == 'done'
    assert [c[1] for c in pve.calls] == [101]


@pytest.mark.parametrize('limit,peak', [(1, 1), (2, 2)])
def test_concurrency(client, pve, limit, peak):
    run(client, 100, 101, 102, 103, max_concurrent=limit)
    assert pve.peak == peak


def test_command_in_vm(client, pve):
    s = run(client, 100, action='command', command='apt update')
    assert pve.calls == [('/nodes/n1/qemu/100/agent/exec', ['/bin/sh', '-c', 'apt update'])]
    assert s['vms'][0]['message'] == 'fait'
    pve.exec = {'exited': 1, 'exitcode': 2, 'err-data': 'raté'}
    s = run(client, 100, action='command', command='x')
    assert statuses(s) == ['error'] and 'raté' in s['vms'][0]['message']


@pytest.mark.parametrize('out,status', [
    ('ok\nharmony-exit:0\n', 'done'), ('harmony-exit:100\n', 'error'), ('coupé', 'error')])
def test_command_in_container(client, pve, monkeypatch, out, status):
    sent = []
    monkeypatch.setattr(ru, 'ssh_exec', lambda cid, cmd, node, timeout: (sent.append(cmd), (out, ''))[1])
    assert statuses(run(client, 200, action='command', command="echo 'a'; id")) == [status]
    assert sent[1].startswith("pct exec 200 -- sh -c 'echo '\"'\"'a'\"'\"'; id' 2>&1;")


def test_cancel_lets_current_vm_finish(client, pve):
    pve.gate = threading.Event()
    sid = start(client, 100, 101).get_json()['id']
    assert start(client, 102).status_code == 409
    assert client.post(f'{URL}/{sid}/cancel').get_json()['status'] == 'cancelling'
    pve.gate.set()
    s = finish(client)
    assert s['status'] == 'cancelled' and statuses(s) == ['done', 'skipped']


@pytest.mark.parametrize('body', [
    {'vm_list': []}, {'vm_list': [{'vmid': 999}]}, {'vm_list': ['x']}, {'action': 'autre'},
    {'action': 'command', 'command': ' '}])
def test_bad_requests(client, pve, body):
    r = client.post(URL, json={'vm_list': [{'vmid': 100}], 'action': 'reboot', **body})
    assert r.status_code == 400 and pve.calls == []


def test_nothing_is_simulated_without_cluster(client):
    r = client.post('/api/clusters/absent/rolling-update',
                    json={'vm_list': [{'vmid': 1}], 'action': 'reboot'})
    assert r.status_code == 404
    assert client.get('/api/clusters/absent/rolling-update').get_json() is None


def test_unknown_session(client, pve):
    assert client.get(f'{URL}/x/status').status_code == 404
    assert client.post(f'{URL}/x/cancel').status_code == 404


def test_viewer_sees_no_command():
    from harmony.auth.roles import is_allowed
    assert not is_allowed('viewer', 'rolling_update.get_last_session', 'GET')
