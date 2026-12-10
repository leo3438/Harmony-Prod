# -*- coding: utf-8 -*-
"""Restauration et création de VM : la bonne route Proxmox, et les échecs visibles."""

import pytest
import requests

from harmony.proxmox import manager as mgr
from harmony.proxmox.client import ProxmoxClient, PveApiError

VM = 'nas:backup/vzdump-qemu-100-2026_12_01.vma.zst'
CT = 'nas:backup/vzdump-lxc-200-2026_12_01.tar.zst'
PBS_VM, PBS_CT = 'pbs:backup/vm/100/2026-12-01T00:00:00Z', 'pbs:backup/ct/200/2026-12-01T00:00:00Z'
ODD = 'nas:backup/inconnu.zst'
UPID = 'UPID:n1:1:2:3:qmrestore:100:root@pam:'


class Pve(ProxmoxClient):
    """Vrai client, dont seul le réseau est remplacé."""

    def __init__(self):
        super().__init__('h', token_id='t', token_secret='s')
        self.posts, self.error = [], None

    def _request(self, method, path, params=None, data=None):
        if method == 'POST':
            if self.error:
                raise self.error
            self.posts.append((path, data))
            return UPID
        if path == '/nodes':
            return [{'node': 'n1', 'status': 'online'}, {'node': 'n2', 'status': 'offline'}]
        if path == '/cluster/resources':
            return [{'type': 'qemu', 'vmid': 100, 'name': 'db', 'status': 'running', 'node': 'n1'}]
        if path == '/nodes/n1/storage':
            return [{'storage': 'nas', 'active': 1, 'shared': 1, 'content': 'backup,images'},
                    {'storage': 'off', 'active': 0}]
        if path.endswith('/content'):
            return [{'volid': v, 'vmid': 200 if 'lxc' in v or '/ct/' in v else 100}
                    for v in (VM, CT, PBS_VM, PBS_CT, ODD)]
        if path == '/nodes/n2/storage':
            raise PveApiError(595, 'nœud éteint')
        raise AssertionError(path)


@pytest.fixture()
def pve():
    fake = Pve()
    mgr.register('cr', fake)
    yield fake
    mgr.unregister('cr')


def restore(client, **kw):
    return client.post('/api/restore/execute', json={
        'cluster_id': 'cr', 'volid': VM, 'vmid': 100, 'node': 'n1', 'storage': 'nas', **kw})


@pytest.mark.parametrize('volid,path', [
    (VM, '/nodes/n1/qemu'), (PBS_VM, '/nodes/n1/qemu'),
    (CT, '/nodes/n1/lxc'), (PBS_CT, '/nodes/n1/lxc')])
def test_uses_the_real_proxmox_route(client, pve, volid, path):
    r = restore(client, volid=volid, start=True)
    assert r.status_code == 202 and r.get_json()['upid'] == UPID
    (called, data), = pve.posts
    assert called == path and data['start'] == 1
    if path.endswith('qemu'):
        assert data['archive'] == volid
    else:
        assert data['ostemplate'] == volid and data['restore'] == 1 and 'archive' not in data


@pytest.mark.parametrize('overwrite', [False, None, 'true', 1])
def test_never_overwrites_by_accident(client, pve, overwrite):
    restore(client, overwrite=overwrite)
    assert 'force' not in pve.posts[0][1]


def test_overwrites_when_asked(client, pve):
    restore(client, overwrite=True)
    assert pve.posts[0][1]['force'] == 1 and 'unique' not in pve.posts[0][1]


def test_copy_gets_its_own_mac(client, pve):
    restore(client, vmid=555)
    assert pve.posts[0][1]['unique'] == 1


def test_proxmox_refusal_is_reported(client, pve):
    pve.error = PveApiError(500, 'VM 100 already exists')
    r = restore(client)
    assert r.status_code == 502 and 'already exists' in r.get_json()['error']


@pytest.mark.parametrize('change,code', [
    ({'cluster_id': 'x'}, 404), ({'volid': 'nas:backup/autre'}, 404), ({'volid': ''}, 400),
    ({'volid': ODD}, 400), ({'node': ''}, 400), ({'storage': ''}, 400), ({'vmid': 0}, 400),
    ({'vmid': '100'}, 400), ({'vmid': True}, 400), ({'vmid': None}, 400)])
def test_bad_requests(client, pve, change, code):
    assert restore(client, **change).status_code == code and pve.posts == []


def test_lists_are_real(client, pve):
    data = client.get('/api/restore/backups?cluster_id=cr').get_json()
    assert {b['volid']: b['vm_type'] for b in data['backups']} == {
        VM: 'qemu', CT: 'lxc', PBS_VM: 'qemu', PBS_CT: 'lxc', ODD: None}
    assert 'nœud éteint' in data['errors'][0]
    data = client.get('/api/restore/targets?cluster_id=cr').get_json()
    assert [n['node'] for n in data['nodes']] == ['n1']
    assert [s['storage'] for s in data['nodes'][0]['storages']] == ['nas']
    assert data['vms'][0]['vmid'] == 100
    for path in ('backups', 'targets'):
        assert client.get(f'/api/restore/{path}').status_code == 404


def test_creation_lets_proxmox_start_the_vm():
    """Démarrer soi-même échouait en silence : la création n'était pas finie."""
    pve = Pve()
    pve.create_vm('n1', 1, 'a', 1, 1, '1', 's', 'i', 'b', start_after=True)
    pve.create_lxc('n1', 2, 'a', 1, 1, '1', 's', 't', 'p', 'b', start_after=True)
    pve.create_vm('n1', 3, 'a', 1, 1, '1', 's', 'i', 'b')
    assert [d.get('start') for _, d in pve.posts] == [1, 1, None]


# ── Client Proxmox ──────────────────────────────────────────────────────────

def response(code, body='', reason=''):
    r = requests.Response()
    r.status_code, r._content, r.reason = code, body.encode(), reason
    return r


@pytest.mark.parametrize('body,reason,expected', [
    ('{"data":null}', 'VM 100 already exists', 'VM 100 already exists'),
    ('{"data":null,"errors":{"vmid":"bad"}}', 'Parameter failed', 'Parameter failed — vmid : bad'),
    ('{"data":null,"message":"no such VM\\n"}', 'x', 'no such VM'),
    ('pas du json', '', 'pas du json'), ('[]', 'Panne', '[]'), ('{}', '', 'Erreur Proxmox 500')])
def test_proxmox_reason_is_kept(body, reason, expected):
    with pytest.raises(PveApiError) as e:
        ProxmoxClient._raise_for_status(response(500, body, reason))
    assert str(e.value) == expected


def test_expired_ticket_is_renewed(monkeypatch):
    pve = ProxmoxClient('h', username='root@pam', password='p')
    logins = []

    def login():
        logins.append(1)
        pve._ticket = f't{len(logins)}'
        return True
    monkeypatch.setattr(pve, 'login', login)
    monkeypatch.setattr(pve, '_send', lambda *a, **k: response(
        200 if pve._ticket == 't2' else 401, '{"data": 7}'))
    assert pve.get('/x') == 7 and len(logins) == 2
    # Refus persistant : une seule nouvelle tentative, pas de boucle
    monkeypatch.setattr(pve, '_send', lambda *a, **k: response(401))
    with pytest.raises(PveApiError):
        pve.get('/x')
    assert len(logins) == 3
