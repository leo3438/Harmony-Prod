# -*- coding: utf-8 -*-
"""Exports YAML et Terraform tirés de la vraie configuration ; import vérifié avant de créer."""

import pytest
import yaml

from harmony import freeze
from harmony.proxmox import manager as mgr
from harmony.proxmox.client import ProxmoxClient

CID = 'yc'
URL = f'/api/clusters/{CID}/vms'
VM = {'type': 'qemu', 'vmid': 100, 'name': 'web', 'node': 'n1', 'maxcpu': 2, 'maxmem': 2 * 1024 ** 3}
CT = {'type': 'lxc', 'vmid': 101, 'name': 'web', 'node': 'n1', 'maxcpu': 1, 'maxmem': 1024 ** 3}
CONFIGS = {
    100: {'cores': 4, 'memory': 4096, 'scsi0': 'ceph:vm-100-disk-0,iothread=1,size=32G',
          'scsi1': 'fast:vm-100-disk-1,size=512M', 'ide2': 'nas:iso/debian.iso,media=cdrom',
          'net0': 'virtio=AA:BB,bridge=vmbr1,tag=20', 'tags': 'prod;web'},
    101: {'cores': 1, 'memory': 512, 'rootfs': 'ssd:subvol-101-disk-0,size=8G',
          'net0': 'name=eth0,bridge=vmbr2,hwaddr=CC:DD,ip=10.0.0.5/24,type=veth'},
}
RESOURCES = {
    'isos': [{'volid': 'nas:iso/debian.iso'}], 'templates': [{'volid': 'nas:vztmpl/debian.tar.zst'}],
    'storages': [{'storage': 'ceph', 'content': 'images,rootdir'}, {'storage': 'nas', 'content': 'iso,vztmpl'}],
    'bridges': [{'iface': 'vmbr0'}, {'iface': 'vmbr1'}], 'errors': [],
}


class Pve(ProxmoxClient):
    def __init__(self):
        super().__init__('10.1.1.1', token_id='t', token_secret='s')
        self.created, self.broken = [], set()

    def cluster_resources(self, kind=None):
        return [VM, CT]

    def vm_config(self, node, kind, vmid):
        if vmid in self.broken:
            raise RuntimeError('config illisible')
        return CONFIGS[vmid]

    def nodes(self):
        return [{'node': 'n1', 'status': 'online'}, {'node': 'n2', 'status': 'offline'}]

    def provision_resources(self, node):
        return RESOURCES

    def qemu_next_id(self, vmid=None):
        return 100

    def _post(self, path, data=None):
        self.created.append((path, data))
        return f'UPID:{data["vmid"]}'


@pytest.fixture()
def pve(client):
    fake = Pve()
    mgr.register(CID, fake)
    yield fake
    mgr.unregister(CID)


def test_yaml_export_reads_the_configuration(client, pve):
    text = client.get(f'{URL}/export-yaml').get_data(as_text=True)
    assert text.startswith('# Flotte exportée par Harmony')
    vm, ct = yaml.safe_load(text)['vms']
    assert vm == {'name': 'web', 'type': 'qemu', 'node': 'n1', 'vmid': 100, 'cores': 4, 'memory': 4096,
                  'disk': 32, 'storage': 'ceph', 'bridge': 'vmbr1', 'vlan': 20,
                  'image': 'nas:iso/debian.iso', 'tags': 'prod;web'}
    assert ct == {'name': 'web', 'type': 'lxc', 'node': 'n1', 'vmid': 101, 'cores': 1, 'memory': 512,
                  'disk': 8, 'storage': 'ssd', 'bridge': 'vmbr2', 'ip': '10.0.0.5/24'}


def test_terraform_export_reads_the_configuration(client, pve):
    hcl = client.get(f'/api/clusters/{CID}/terraform/export').get_data(as_text=True)
    assert 'resource "proxmox_vm_qemu" "web_100"' in hcl and 'resource "proxmox_lxc" "web_101"' in hcl
    assert 'storage = "ceph"' in hcl and 'size    = "32G"' in hcl and 'storage = "fast"' in hcl
    assert 'size    = "1G"' in hcl  # 512 Mo, arrondi au-dessus
    assert 'bridge = "vmbr1"' in hcl and 'tag    = 20' in hcl and 'bridge = "vmbr2"' in hcl
    assert 'ip     = "10.0.0.5/24"' in hcl and 'local-lvm' not in hcl and 'vmbr0' not in hcl


@pytest.mark.parametrize('path', ['/vms/export-yaml', '/terraform/export'])
def test_unreadable_vm_is_named(client, pve, path):
    pve.broken = {101}
    text = client.get(f'/api/clusters/{CID}{path}').get_data(as_text=True)
    assert '101 (web) : config illisible' in text and 'vmid: 101' not in text and 'web_101' not in text


def test_terraform_strings_are_escaped():
    from harmony.api.terraform import _str, _ident
    assert _str('a"b${x}\\\\') == '"a\\"b$${x}\\\\\\\\"'
    assert _ident('9 vies', 5) == 'vm_9_vies_5'


GOOD = '''
vms:
  - name: api
    type: qemu
    node: n1
    cores: 2
    memory: 2048
    disk: 20
    storage: ceph
    bridge: vmbr0
    image: nas:iso/debian.iso
    tags: prod, api
  - name: cache
    type: lxc
    node: n1
    vmid: 150
    cores: 1
    memory: 512
    disk: 8
    storage: ceph
    bridge: vmbr1
    image: nas:vztmpl/debian.tar.zst
    password: secret-root
'''


def test_check_creates_nothing(client, pve):
    r = client.post(f'{URL}/import-yaml/check', json={'yaml_content': GOOD})
    body = r.get_json()
    assert r.status_code == 200 and body['ready'] is True and pve.created == []
    api, cache = body['plan']
    assert (api['vmid'], cache['vmid']) == (102, 150)  # 100 et 101 sont pris
    assert api['warnings'] == []
    assert 'secret-root' not in r.get_data(as_text=True)


def test_import_creates_after_checking(client, pve):
    r = client.post(f'{URL}/import-yaml', json={'yaml_content': GOOD})
    assert r.status_code == 200
    assert [x['upid'] for x in r.get_json()['results']] == ['UPID:102', 'UPID:150']
    (qemu, vm), (lxc, ct) = pve.created
    assert qemu == '/nodes/n1/qemu' and vm['scsi0'] == 'ceph:20' and vm['tags'] == 'prod;api'
    assert lxc == '/nodes/n1/lxc' and ct['net0'].startswith('name=eth0,bridge=vmbr1') and ct['password'] == 'secret-root'


@pytest.mark.parametrize('change,problem', [
    (('node: n1', 'node: n2', 1), 'Nœud n2 inconnu ou éteint'),
    (('storage: ceph', 'storage: nas', 1), "n'accepte pas de disque"),
    (('storage: ceph', 'storage: absent', 1), 'Stockage absent absent de n1'),
    (('bridge: vmbr0', 'bridge: vmbr9', 1), 'Pont réseau vmbr9 absent'),
    (('nas:iso/debian.iso', 'nas:iso/autre.iso', 1), 'Image nas:iso/autre.iso introuvable'),
    (('vmid: 150', 'vmid: 101', 1), 'VMID 101 déjà pris'),
    (('password: secret-root', 'password: x', 1), 'Mot de passe root'),
    (('tags: prod, api', 'tags: "$(id)"', 1), 'Tags invalides'),
])
def test_one_problem_blocks_everything(client, pve, change, problem):
    text = GOOD.replace(*change)
    check = client.post(f'{URL}/import-yaml/check', json={'yaml_content': text}).get_json()
    assert check['ready'] is False
    assert any(problem in p for vm in check['plan'] for p in vm['problems'])
    r = client.post(f'{URL}/import-yaml', json={'yaml_content': text})
    assert r.status_code == 400 and pve.created == []


@pytest.mark.parametrize('text', ['', 'vms: [', 'vms: []', 'autre: 1', 'vms:\n' + '  - {}\n' * 51])
def test_unreadable_yaml(client, pve, text):
    assert client.post(f'{URL}/import-yaml/check', json={'yaml_content': text}).status_code == 400


def test_simulation_is_allowed_during_a_freeze(secured_app):
    rule, = secured_app.url_map.iter_rules('vm_yaml.check_yaml')
    assert not freeze.blocks('vm_yaml.check_yaml', rule.rule, 'POST')
