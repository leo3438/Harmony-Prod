# -*- coding: utf-8 -*-
"""Pools, réseau et Ceph : ce que Proxmox répond, tel que les pages l'attendent."""

import pytest

from harmony.proxmox import manager as mgr
from harmony.proxmox.client import ProxmoxClient, PveApiError

BASE = '/api/clusters/cq'


class Pve(ProxmoxClient):
    """Vrai client, dont seul le réseau est remplacé."""

    def __init__(self):
        super().__init__('h', token_id='t', token_secret='s')
        self.answers, self.calls = {}, []

    def _request(self, method, path, params=None, data=None):
        if method != 'GET':
            self.calls.append((method, path, data))
            return None
        if path not in self.answers:
            raise PveApiError(501, f"Method 'GET {path}' not implemented")
        return self.answers[path]


@pytest.fixture()
def pve():
    fake = Pve()
    mgr.register('cq', fake)
    yield fake
    mgr.unregister('cq')


# ── Pools ───────────────────────────────────────────────────────────────────

@pytest.fixture()
def pools(pve):
    pve.answers = {
        '/pools': [{'poolid': 'prod', 'comment': 'Production'}, {'poolid': 'vide'}],
        '/cluster/resources': [
            {'type': 'qemu', 'vmid': 100, 'name': 'web', 'pool': 'prod'},
            {'type': 'lxc', 'vmid': 101, 'pool': 'prod'},
            {'type': 'qemu', 'vmid': 102, 'name': 'seule'}],
    }
    return pve


def test_pools_count_their_vms(client, pools):
    assert client.get(f'{BASE}/pools').get_json() == [
        {'poolid': 'prod', 'comment': 'Production', 'members': 2},
        {'poolid': 'vide', 'comment': '', 'members': 0}]
    vms = client.get(f'{BASE}/pools/prod').get_json()['vms']
    assert [(vm['vmid'], vm['name'], vm['type']) for vm in vms] == [(100, 'web', 'qemu'), (101, '101', 'lxc')]


def test_pool_changes_reach_proxmox(client, pools):
    assert client.post(f'{BASE}/pools', json={'poolid': 'neuf'}).status_code == 201
    assert client.put(f'{BASE}/pools/neuf', json={'vms_add': [100, 101]}).status_code == 200
    assert client.put(f'{BASE}/pools/neuf', json={'vms_del': [100]}).status_code == 200
    assert client.delete(f'{BASE}/pools/neuf').status_code == 200
    assert pools.calls == [
        ('POST', '/pools', {'poolid': 'neuf'}),
        ('PUT', '/pools/neuf', {'vms': '100,101'}),
        ('PUT', '/pools/neuf', {'vms': '100', 'delete': 1}),
        ('DELETE', '/pools/neuf', None)]


@pytest.mark.parametrize('method,path,body', [
    ('POST', '/pools', {'poolid': '../x'}), ('POST', '/pools', {}),
    ('PUT', '/pools/p', {}), ('PUT', '/pools/p', {'vms_add': ['1,2']}), ('PUT', '/pools/p', {'vms_del': 100})])
def test_wrong_pool_requests_stop_here(client, pools, method, path, body):
    assert client.open(BASE + path, method=method, json=body).status_code == 400
    assert pools.calls == []


# ── Réseau ──────────────────────────────────────────────────────────────────

def test_node_interfaces(client, pve):
    pve.answers = {'/nodes/n1/network': [{'iface': 'vmbr0', 'type': 'bridge'}]}
    assert client.get(f'{BASE}/nodes/n1/networks').get_json() == [{'iface': 'vmbr0', 'type': 'bridge'}]


@pytest.mark.parametrize('kind,raw,expected', [
    ('qemu', 'virtio=AA:BB:CC:DD:EE:FF,bridge=vmbr0,tag=5', ('virtio', 'AA:BB:CC:DD:EE:FF', 'vmbr0')),
    ('lxc', 'name=eth0,bridge=vmbr1,hwaddr=AA:BB:CC:DD:EE:00,ip=dhcp,type=veth', ('veth', 'AA:BB:CC:DD:EE:00', 'vmbr1'))])
def test_vm_interfaces(client, pve, kind, raw, expected):
    pve.answers = {f'/nodes/n1/{kind}/100/config': {'net12': raw, 'net2': raw, 'netmask': 'x'}}
    rows = client.get(f'{BASE}/vms/{kind}/100/networks?node=n1').get_json()
    assert [r['key'] for r in rows] == ['net2', 'net12']
    assert (rows[0]['model'], rows[0]['mac'], rows[0]['bridge']) == expected


# ── Ceph ────────────────────────────────────────────────────────────────────

@pytest.mark.parametrize('path', ['pool', 'pools'])
def test_ceph_pools_on_old_and_new_proxmox(client, pve, path):
    pve.answers = {f'/nodes/n1/ceph/{path}': [
        {'pool': 1, 'pool_name': 'vms', 'size': 3, 'pg_num': 128, 'bytes_used': 500, 'percent_used': 0.25}]}
    assert client.get(f'{BASE}/ceph/pools?node=n1').get_json() == [
        {'pool': 'vms', 'size': 3, 'pg_num': 128, 'used': 500, 'used_pct': 25}]


def test_ceph_osds_come_out_of_their_tree(client, pve):
    pve.answers = {'/nodes/n1/ceph/osd': {'root': {'children': [{'type': 'root', 'name': 'default', 'children': [
        {'type': 'host', 'name': 'n1', 'children': [
            {'type': 'osd', 'id': '10', 'status': 'down', 'crush_weight': 1.5},
            {'type': 'osd', 'id': '2', 'name': 'osd.2', 'status': 'up', 'crush_weight': 1, 'percent_used': 42.5}]}]}]}}}
    assert client.get(f'{BASE}/ceph/osds?node=n1').get_json() == [
        {'id': 2, 'name': 'osd.2', 'host': 'n1', 'status': 'up', 'weight': 1, 'used_pct': 42.5},
        {'id': 10, 'name': 'osd.10', 'host': 'n1', 'status': 'down', 'weight': 1.5, 'used_pct': 0}]


# ── Chemins piégés ──────────────────────────────────────────────────────────

@pytest.mark.parametrize('node', ['../access/users?', '..', '%2e%2e/access', 'n1#', './x'])
def test_a_node_name_cannot_reach_another_proxmox_page(node):
    pve = ProxmoxClient('h', token_id='t', token_secret='s')
    pve._session = None  # tout envoi réseau ferait planter le test
    with pytest.raises(PveApiError) as error:
        pve.ceph_status(node)
    assert error.value.status == 400
