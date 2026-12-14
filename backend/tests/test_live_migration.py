# -*- coding: utf-8 -*-
"""Migration à chaud : le serveur dit ce que Proxmox dit de la cible choisie."""

import pytest

from harmony.proxmox import manager as mgr
from harmony.proxmox.client import ProxmoxClient, PveApiError

CHECK = '/api/clusters/lm/vms/qemu/100/migrate/check?node=n1&target=n2'


class Pve(ProxmoxClient):
    def __init__(self):
        super().__init__('h', token_id='t', token_secret='s')
        self.answer, self.posts = {'running': 1, 'allowed_nodes': ['n2'], 'not_allowed_nodes': {}}, []

    def _request(self, method, path, params=None, data=None):
        if method == 'POST':
            self.posts.append((path, data))
            return 'UPID:m'
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


@pytest.fixture()
def pve(client):
    fake = Pve()
    mgr.register('lm', fake)
    yield fake
    mgr.unregister('lm')


def check(client, url=CHECK):
    return client.get(url).get_json()


def test_allowed_target(client, pve):
    assert check(client) == {'allowed': True, 'reasons': [], 'warnings': [], 'running': True,
                             'local_disks': [], 'local_resources': []}


def test_target_refused_by_proxmox(client, pve):
    pve.answer = {'running': 1, 'allowed_nodes': [], 'not_allowed_nodes': {'n2': {'unavailable_storages': ['local-zfs']}}}
    r = check(client)
    assert r['allowed'] is False and r['reasons'] == ['n2 : stockages absents sur la cible (local-zfs)']


def test_target_proxmox_does_not_offer(client, pve):
    pve.answer = {'running': 1, 'allowed_nodes': ['n3'], 'not_allowed_nodes': {}}
    r = check(client)
    assert r['allowed'] is False and 'hors ligne' in r['reasons'][0]


def test_same_node(client, pve):
    assert check(client, CHECK.replace('n2', 'n1'))['allowed'] is False


def test_passthrough_blocks_a_running_vm(client, pve):
    pve.answer = {'running': 1, 'allowed_nodes': ['n2'], 'local_resources': ['hostpci0']}
    assert 'hostpci0' in check(client)['reasons'][0]
    pve.answer['running'] = 0
    assert check(client)['allowed'] is True


def test_local_disks_are_a_warning(client, pve):
    pve.answer = {'running': 1, 'allowed_nodes': ['n2'], 'local_disks': [{'volid': 'local-lvm:vm-100-disk-0'}]}
    r = check(client)
    assert r['allowed'] is True and 'local-lvm:vm-100-disk-0' in r['warnings'][0]


def test_unreadable_check_is_an_error(client, pve):
    pve.answer = PveApiError(500, 'nœud injoignable')
    r = client.get(CHECK)
    assert r.status_code >= 500 and 'injoignable' in r.get_json()['error']


def test_online_migration_takes_local_disks(client, pve):
    client.post('/api/clusters/lm/vms/qemu/100/migrate', json={'node': 'n1', 'target': 'n2'})
    (path, data), = pve.posts
    assert path == '/nodes/n1/qemu/100/migrate' and data['with-local-disks'] == 1
