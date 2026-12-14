# -*- coding: utf-8 -*-
"""Un stockage de sauvegardes illisible est signalé, pas ignoré."""

import pytest

from harmony.proxmox import manager as mgr
from harmony.proxmox.client import ProxmoxClient

VM = '/api/clusters/cs/vms/qemu/100/backups?node=n1'
HISTORY = '/api/clusters/cs/nodes/n1/backup-history'
BACKUP = {'volid': 'nas:backup/vzdump-qemu-100.vma.zst', 'vmid': 100, 'ctime': 5}


class Pve(ProxmoxClient):
    def __init__(self):
        super().__init__('h', token_id='t', token_secret='s')
        self.broken, self.no_storages = set(), False

    def _request(self, method, path, params=None, data=None):
        if path == '/nodes/n1/storage':
            if self.no_storages:
                raise RuntimeError('nœud injoignable')
            return [{'storage': 'nas', 'active': 1}, {'storage': 'pbs', 'active': 1}]
        storage = path.split('/')[4]
        if storage in self.broken:
            raise RuntimeError(f'{storage} hors ligne')
        return [{**BACKUP, 'volid': f'{storage}:backup/x'}]


@pytest.fixture()
def pve(client):
    fake = Pve()
    mgr.register('cs', fake)
    yield fake
    mgr.unregister('cs')


@pytest.mark.parametrize('url', [VM, HISTORY])
def test_every_storage_is_read(client, pve, url):
    r = client.get(url).get_json()
    assert len(r['backups']) == 2 and r['errors'] == []


@pytest.mark.parametrize('url', [VM, HISTORY])
def test_unreadable_storage_is_named(client, pve, url):
    pve.broken = {'pbs'}
    r = client.get(url)
    assert r.status_code == 200
    body = r.get_json()
    assert len(body['backups']) == 1 and body['errors'] == ['pbs : pbs hors ligne']


@pytest.mark.parametrize('url', [VM, HISTORY])
def test_nothing_readable_is_an_error(client, pve, url):
    pve.broken = {'nas', 'pbs'}
    r = client.get(url)
    assert r.status_code == 502 and 'nas hors ligne' in r.get_json()['error']


@pytest.mark.parametrize('url', [VM, HISTORY, '/api/clusters/cs/nodes/n1/backup-storages'])
def test_storage_list_failure_is_an_error(client, pve, url):
    pve.no_storages = True
    r = client.get(url)
    assert r.status_code == 502 and 'injoignable' in r.get_json()['error']


def test_chosen_storage_failure_is_an_error(client, pve):
    pve.broken = {'nas'}
    assert client.get(VM + '&storage=nas').status_code == 502
