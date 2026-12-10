# -*- coding: utf-8 -*-
"""Migration entre clusters : le VMID doit être libre sur la destination."""

import pytest

from harmony.api import migration
from harmony.proxmox import manager as mgr
from harmony.proxmox.client import ProxmoxClient, PveApiError

JOB = {'src_cluster': 'ms', 'src_node': 'n1', 'vm_type': 'qemu', 'vmid': 100,
       'dst_cluster': 'md', 'dst_node': 'n2', 'dst_storage': 'ssd', 'dst_bridge': 'vmbr0'}


class Pve(ProxmoxClient):
    """Vrai client, dont seul le réseau est remplacé."""

    def __init__(self, free, used=()):
        super().__init__('h', token_id='t', token_secret='s')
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
        return {}

    def get_tls_fingerprint(self):
        return 'AA:BB'

    def ping(self):
        return True, ''


@pytest.fixture()
def run(monkeypatch):
    """Lance une migration jusqu'au bout → (tâche, source)."""
    monkeypatch.setattr(migration, '_wait_task', lambda *a: None)

    def run(dst, **options):
        src = Pve(free=777)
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
