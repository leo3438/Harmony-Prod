# -*- coding: utf-8 -*-
"""Création de VM et de conteneurs."""

import pytest

from harmony.proxmox import manager as mgr
from harmony.proxmox.client import ProxmoxClient, PveApiError

URL = '/api/clusters/cp/provision'
UPID = 'UPID:n1:1:2:3:qmcreate:123:root@pam:'
VM = {'type': 'qemu', 'node': 'n1', 'vmid': 123, 'name': 'web', 'memory': 2048, 'cores': 2,
      'disk': 20, 'storage': 'ssd', 'image': 'nas:iso/debian 12.iso', 'bridge': 'vmbr0',
      'start': True}
CT = {**VM, 'type': 'lxc', 'image': 'nas:vztmpl/deb.tar.zst', 'password': 'secret'}


class Pve(ProxmoxClient):
    """Vrai client, dont seul le réseau est remplacé."""

    def __init__(self):
        super().__init__('h', token_id='t', token_secret='s')
        self.posts, self.broken = [], set()

    def _request(self, method, path, params=None, data=None):
        if path in self.broken:
            raise PveApiError(500, 'panne')
        if method == 'POST':
            self.posts.append((path, data))
            return UPID
        return {
            '/cluster/nextid': '123',
            '/nodes/n1/storage': [
                {'storage': 'nas', 'active': 1, 'content': 'iso,vztmpl'},
                {'storage': 'ssd', 'active': 1, 'content': 'images,rootdir'},
                {'storage': 'off', 'active': 0, 'content': 'iso'}],
            '/nodes/n1/storage/nas/content': [{'volid': f"nas:{(params or {}).get('content')}/x"}],
            '/nodes/n1/network': [{'iface': 'vmbr0', 'active': 1}],
        }[path]


@pytest.fixture()
def pve():
    fake = Pve()
    mgr.register('cp', fake)
    yield fake
    mgr.unregister('cp')


def test_creates_a_vm(client, pve):
    r = client.post(URL, json={**VM, 'vlan': 30})
    assert r.status_code == 202 and r.get_json() == {'upid': UPID}
    (path, data), = pve.posts
    assert path == '/nodes/n1/qemu'
    assert data['scsi0'] == 'ssd:20'          # « 20G » est refusé par Proxmox
    assert data['ide2'] == 'nas:iso/debian 12.iso,media=cdrom'
    assert data['net0'] == 'virtio,bridge=vmbr0,tag=30'
    assert data['start'] == 1
    assert data['boot'] == 'order=scsi0;ide2'  # sinon l'installation recommence sans fin


def test_creates_a_container(client, pve):
    r = client.post(URL, json={**CT, 'ip': '10.0.0.5/24', 'gateway': '10.0.0.1', 'start': False})
    assert r.status_code == 202
    (path, data), = pve.posts
    assert path == '/nodes/n1/lxc'
    assert data['rootfs'] == 'ssd:20' and data['cores'] == 2 and data['password'] == 'secret'
    assert data['net0'] == 'name=eth0,bridge=vmbr0,ip=10.0.0.5/24,gw=10.0.0.1'
    assert data['unprivileged'] == 1 and 'start' not in data


def test_container_uses_dhcp_by_default(client, pve):
    client.post(URL, json=CT)
    assert pve.posts[0][1]['net0'] == 'name=eth0,bridge=vmbr0,ip=dhcp'


@pytest.mark.parametrize('change', [
    {'type': 'autre'}, {'node': ''}, {'node': '../x'}, {'vmid': 99}, {'vmid': '123'}, {'vmid': True},
    {'name': 'a b'}, {'name': ''}, {'memory': 0}, {'cores': None}, {'disk': '20G'},
    {'storage': 'ssd,x=1'}, {'bridge': 'vmbr0,firewall=0'}, {'image': 'debian.iso'},
    {'image': 'nas:iso/x,media=disk'}, {'image': 'nas:iso/x.iso'}, {'vlan': 5000},
    {'password': ''}, {'password': None}, {'password': 'abc'},
    {'ip': '10.0.0.5'}, {'ip': '10.0.0.5/24,x=1'}, {'ip': '10.0.0.5/24', 'gateway': 'x'}])
def test_bad_requests(client, pve, change):
    r = client.post(URL, json={**CT, **change})
    assert r.status_code == 400 and r.get_json()['error'] and pve.posts == []


@pytest.mark.parametrize('body', [None, [], 'x'])
def test_bad_body(client, pve, body):
    assert client.post(URL, json=body).status_code == 400


def test_proxmox_refusal_is_reported(client, pve):
    pve.broken.add('/nodes/n1/qemu')
    r = client.post(URL, json=VM)
    assert r.status_code == 502 and 'panne' in r.get_json()['error']


def test_resources(client, pve):
    data = client.get(f'{URL}/resources?node=n1').get_json()
    assert [i['volid'] for i in data['isos']] == ['nas:iso/x']
    assert [i['volid'] for i in data['templates']] == ['nas:vztmpl/x']
    assert [s['storage'] for s in data['storages']] == ['nas', 'ssd']
    assert data['bridges'] == [{'iface': 'vmbr0', 'active': True}]
    assert data['next_vmid'] == 123 and data['errors'] == []


def test_resource_failures_are_visible(client, pve):
    pve.broken.add('/nodes/n1/storage/nas/content')
    data = client.get(f'{URL}/resources?node=n1').get_json()
    assert data['isos'] == [] and 'panne' in data['errors'][0]
    pve.broken.add('/nodes/n1/storage')
    assert client.get(f'{URL}/resources?node=n1').status_code == 502


def test_unknown_cluster(client):
    assert client.get('/api/clusters/x/provision/resources?node=n').status_code == 404
    assert client.post('/api/clusters/x/provision', json=VM).status_code == 404


def test_old_disk_format_still_works():
    """Les templates (4.6) envoient encore « 20G »."""
    assert [ProxmoxClient._gigabytes(v) for v in (20, '20', '20G')] == [20, 20, 20]


def test_root_password_is_not_logged():
    from harmony.auth.audit_filter import summarize_body
    assert 'secret' not in str(summarize_body(CT))


def test_viewer_cannot_create():
    from harmony.auth.roles import is_allowed
    assert not is_allowed('viewer', 'provision.create', 'POST')
