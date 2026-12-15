"""Un identifiant de machine reçu dans l'adresse ne doit jamais devenir une commande."""

import shlex

import pytest

from harmony.plugins.base import path_part
from harmony.plugins.docker_plugin import DockerClient
from harmony.plugins.hyperv import HyperVClient, ps_literal
from harmony.plugins.libvirt_plugin import LibvirtClient

EVIL = 'web; touch /tmp/pwn $(id) `id` "\' \u2019'


def test_virsh_gets_the_name_as_one_argument(monkeypatch):
    client = LibvirtClient('kvm.test', password='x')
    sent = []
    monkeypatch.setattr(client, '_exec', lambda cmd: sent.append(cmd) or (0, 'running', ''))
    client.vm_status('n', 'qemu', EVIL)
    client.vm_action('n', 'qemu', EVIL, 'start')
    for cmd in sent:
        assert shlex.split(cmd)[-1] == EVIL


@pytest.mark.parametrize('name', [EVIL, "it's", 'a\u2018b\u2019c', '$(Remove-Item C:\\)'])
def test_powershell_literal_cannot_be_escaped(name):
    literal = ps_literal(name)
    assert literal.startswith("'") and literal.endswith("'")
    inner = literal[1:-1]
    # Chaque apostrophe (droite ou typographique) est doublée : aucune ne ferme la chaîne
    for q in "'\u2018\u2019\u201a\u201b":
        assert inner.replace(q * 2, '').count(q) == 0


def test_hyperv_quotes_the_name(monkeypatch):
    client = HyperVClient('hv.test', 'u', 'p')
    sent = []
    monkeypatch.setattr(client, '_run_ps', lambda script: sent.append(script) or '')
    client.vm_action('n', 'qemu', '$(evil)', 'start')
    assert sent and all("'$(evil)'" in s and '"$(evil)"' not in s for s in sent)


@pytest.mark.parametrize('bad', ['', '.', '..'])
def test_path_part_refuses_dot_segments(bad):
    with pytest.raises(ValueError):
        path_part(bad)


def test_docker_keeps_the_name_in_one_path_segment(monkeypatch):
    client = DockerClient('docker.test')
    sent = []
    monkeypatch.setattr(client, '_post', lambda path, **kw: sent.append(path))
    client.vm_action('n', 'docker', '../../images/create?fromImage=x', 'start')
    assert sent == ['/containers/..%2F..%2Fimages%2Fcreate%3FfromImage%3Dx/start']


def test_libvirt_reports_the_cpu_count_of_each_machine(monkeypatch):
    client = LibvirtClient('kvm.test', password='x')
    replies = {
        'list': ' Id   Name   State\n-----------------\n 1    web    running\n',
        'dominfo': 'CPU(s):         4\nMax memory:     2097152 KiB\nUsed memory:    1048576 KiB\n',
    }
    monkeypatch.setattr(client, '_virsh', lambda *args: replies[args[0]])
    [vm] = client.vms()
    assert (vm['name'], vm['maxcpu'], vm['maxmem'], vm['mem']) == ('web', 4, 2097152 * 1024, 1048576 * 1024)
