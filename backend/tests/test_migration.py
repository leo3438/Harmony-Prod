# -*- coding: utf-8 -*-
"""Migration entre clusters : VMID, nœud d'arrivée, débit, et suivi jusqu'au bout."""

import pytest

from harmony.api import migration
from harmony.proxmox import manager as mgr
from harmony.proxmox.client import ProxmoxClient, PveApiError

JOB = {'src_cluster': 'ms', 'src_node': 'n1', 'vm_type': 'qemu', 'vmid': 100,
       'dst_cluster': 'md', 'dst_node': 'n2', 'dst_storage': 'ssd', 'dst_bridge': 'vmbr0'}


class Pve(ProxmoxClient):
    """Vrai client, dont seul le réseau est remplacé."""

    def __init__(self, free, used=()):
        super().__init__('10.0.0.1', token_id='t', token_secret='s')
        self.free, self.used, self.posts = free, used, []

    def _request(self, method, path, params=None, data=None):
        if path == '/cluster/nextid':
            if self.free is None:
                raise PveApiError(500, 'cluster sans quorum')
            vmid = (params or {}).get('vmid')
            if vmid in self.used:
                raise PveApiError(400, f'VM {vmid} already exists')
            return str(vmid or self.free)
        if method == 'POST':
            self.posts.append((path, data))
            return 'UPID:x'
        return {
            '/cluster/status': [
                {'type': 'cluster', 'name': 'n2'},
                {'type': 'node', 'name': 'n2', 'online': 1, 'local': 1, 'ip': '192.168.0.1'},
                {'type': 'node', 'name': 'n3', 'online': 1, 'local': 0, 'ip': '10.0.0.3'},
                {'type': 'node', 'name': 'n4', 'online': 0, 'local': 0, 'ip': '10.0.0.4'}],
            '/nodes/n2/network': [{'iface': 'vmbr0', 'type': 'bridge'}, {'iface': 'eth0', 'type': 'eth'}],
            '/nodes/n2/storage': [{'storage': 'ssd', 'content': 'images,rootdir'}, {'storage': 'nas', 'content': 'iso'}],
            '/nodes': [{'node': 'n2'}],
        }.get(path, {})

    def get_tls_fingerprint(self, host=None):
        return f'empreinte-{host}'

    def ping(self):
        return True, ''


@pytest.fixture()
def run(monkeypatch):
    """Lance une migration jusqu'au bout → (tâche, source)."""
    monkeypatch.setattr(migration.time, 'sleep', lambda _: None)
    ends = [{'status': 'running'}, {'status': 'stopped', 'exitstatus': 'OK'}]

    def run(dst, task=ends, **options):
        src = Pve(free=777)
        answers = list(task)

        def status(*_):
            answer = answers.pop(0) if len(answers) > 1 else answers[0]
            if isinstance(answer, Exception):
                raise answer
            return answer
        src.task_status = status
        mgr.register('ms', src)
        mgr.register('md', dst)
        migration._jobs['j'] = {}
        migration._run_migration('j', {**JOB, **options})
        return migration._jobs.pop('j'), src
    yield run
    mgr.unregister('ms')
    mgr.unregister('md')


@pytest.mark.parametrize('kind', ['qemu', 'lxc'])
def test_free_vmid_comes_from_the_destination(run, kind):
    job, src = run(Pve(free=205), vm_type=kind)
    (path, data), = src.posts
    assert path == f'/nodes/n1/{kind}/100/remote_migrate' and data['target-vmid'] == 205
    assert job['status'] == 'success' and job['dst_vmid'] == 205


def test_chosen_vmid_is_kept_when_free(run):
    _, src = run(Pve(free=205), dst_vmid=300)
    assert src.posts[0][1]['target-vmid'] == 300


@pytest.mark.parametrize('dst,options,reason', [
    (Pve(free=205, used=(300,)), {'dst_vmid': 300}, 'already exists'),
    (Pve(free=None), {}, 'sans quorum')])
def test_nothing_starts_without_a_free_vmid(run, dst, options, reason):
    job, src = run(dst, **options)
    assert job['status'] == 'error' and reason in job['message']
    assert src.posts == []


def test_preflight_suggests_the_vmid_of_the_destination(client, run):
    mgr.register('ms', Pve(free=777))
    mgr.register('md', Pve(free=205))
    body = {k: v for k, v in JOB.items() if k != 'dst_storage'}
    assert client.post('/api/migration/preflight', json=body).get_json()['suggested_dst_vmid'] == 205


# ── Nœud d'arrivée ──────────────────────────────────────────────────────────

@pytest.mark.parametrize('node,host', [('n2', '10.0.0.1'), ('n3', '10.0.0.3')])
def test_vm_is_sent_to_the_chosen_node(run, node, host):
    _, src = run(Pve(free=205), dst_node=node)
    assert src.posts[0][1]['target-endpoint'] == \
        f'apitoken=PVEAPIToken=t=s,host={host},port=8006,fingerprint=empreinte-{host}'


def without_token():
    pve = Pve(free=205)
    pve._token_id = pve._token_secret = None
    return pve


@pytest.mark.parametrize('dst,options,reason', [
    (Pve(free=205), {'dst_node': 'n9'}, 'introuvable'),
    (Pve(free=205), {'dst_node': 'n4'}, 'éteint'),
    (without_token(), {}, "jeton d'API")])
def test_nothing_starts_towards_a_wrong_destination(run, dst, options, reason):
    job, src = run(dst, **options)
    assert job['status'] == 'error' and reason in job['message']
    assert src.posts == []


# ── Débit ───────────────────────────────────────────────────────────────────

@pytest.mark.parametrize('kind', ['qemu', 'lxc'])
def test_speed_limit_reaches_proxmox_in_kib(run, kind):
    _, src = run(Pve(free=205), vm_type=kind, bwlimit=100)
    assert src.posts[0][1]['bwlimit'] == 102400


def test_no_speed_limit_by_default(run):
    assert 'bwlimit' not in run(Pve(free=205))[1].posts[0][1]


@pytest.mark.parametrize('bwlimit', [0, -1, '100', 1.5, True])
def test_wrong_speed_limit_is_refused(client, bwlimit):
    r = client.post('/api/migration/start', json={**JOB, 'bwlimit': bwlimit})
    assert r.status_code == 400 and 'débit' in r.get_json()['error']


# ── Suivi ───────────────────────────────────────────────────────────────────

STOPPED = {'status': 'stopped', 'exitstatus': 'OK'}


@pytest.mark.parametrize('task,status,text', [
    ([{'status': 'stopped', 'exitstatus': 'WARNINGS: 1'}], 'success', 'avertissements'),
    ([{'status': 'stopped', 'exitstatus': 'disque plein'}], 'error', 'disque plein'),
    ([{'status': 'stopped'}], 'error', 'inconnu'),
    ([OSError('coupure')] * 74 + [STOPPED], 'success', 'terminée'),    # coupure passagère
    ([OSError('coupure')], 'error', 'continue peut-être'),              # coupure durable
    ([{'status': 'running'}] * 5000 + [STOPPED], 'success', 'terminée'),  # plus de 5 heures
])
def test_job_ends_as_the_task_does(run, task, status, text):
    job, _ = run(Pve(free=205), task=task)
    assert job['status'] == status and text in job['message']


# ── Vérification avant lancement ────────────────────────────────────────────

def preflight(client, dst, **options):
    mgr.register('ms', Pve(free=777))
    mgr.register('md', dst)
    result = client.post('/api/migration/preflight', json={**JOB, **options}).get_json()
    return result['ok'], {c['name'] for c in result['checks'] if not c['ok']}


@pytest.mark.parametrize('dst,options,wrong', [
    (Pve(free=205), {}, set()),
    (Pve(free=205), {'dst_bridge': 'vmbr9'}, {'destination_bridge'}),
    (Pve(free=205), {'dst_bridge': ''}, {'destination_bridge'}),
    (Pve(free=205), {'dst_storage': 'absent'}, {'destination_storage'}),
    (Pve(free=205), {'dst_node': 'n4'}, {'destination_node', 'destination_bridge', 'destination_storage'}),
    (without_token(), {}, {'api_token'})])
def test_preflight_finds_the_problem(client, run, dst, options, wrong):
    assert preflight(client, dst, **options) == (not wrong, wrong)


def test_target_options(client, run):
    mgr.register('ms', Pve(free=1))
    mgr.register('md', Pve(free=1))
    body = client.get('/api/migration/target-options?cluster_id=md&node=n2').get_json()
    assert (body['nodes'], body['bridges']) == (['n2'], ['vmbr0'])
    assert [s['storage'] for s in body['storages']] == ['ssd']


def test_target_options_report_failures(client, run):
    dst = Pve(free=1)
    dst.node_storage = lambda node: 1 / 0
    mgr.register('ms', dst)
    mgr.register('md', dst)
    assert client.get('/api/migration/target-options?cluster_id=md&node=n2').status_code == 502
