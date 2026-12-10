# -*- coding: utf-8 -*-
"""Fonctions qui s'appuient sur des outils système : ping, Ansible, WireGuard."""

import base64
import json
import subprocess
from types import SimpleNamespace

import pytest

from harmony import db
from harmony.api import ansible_api, ipam, wireguard


@pytest.fixture()
def plugins(monkeypatch):
    monkeypatch.setattr(db, 'is_plugin_enabled', lambda _: True)


# ── Ping ────────────────────────────────────────────────────────────────────

@pytest.mark.parametrize('ip', ['-f', '-c 9999', '10.0.0.1; id', 'exemple.fr', '10.0.0'])
def test_ping_refuses_anything_but_an_ip(client, monkeypatch, ip):
    monkeypatch.setattr(ipam.subprocess, 'run', lambda *a, **k: pytest.fail('ping lancé'))
    assert client.post('/api/ipam/ping', json={'ip': ip}).status_code == 400


@pytest.mark.parametrize('system,wait', [('Linux', '1'), ('Darwin', '1000')])
def test_ping_waits_one_second(client, monkeypatch, system, wait):
    seen = []
    monkeypatch.setattr(ipam.platform, 'system', lambda: system)
    monkeypatch.setattr(ipam.subprocess, 'run', lambda cmd, **k: seen.append(cmd) or
                        subprocess.CompletedProcess(cmd, 0, 'time=1.5 ms', ''))
    r = client.post('/api/ipam/ping', json={'ip': '10.0.0.1'})
    assert r.get_json() == {'alive': True, 'latency_ms': 1.5}
    assert seen == [['ping', '-c', '1', '-W', wait, '10.0.0.1']]


def test_missing_ping_is_not_a_dead_host(client, monkeypatch):
    def missing(*a, **k):
        raise FileNotFoundError('ping')
    monkeypatch.setattr(ipam.subprocess, 'run', missing)
    assert client.post('/api/ipam/ping', json={'ip': '10.0.0.1'}).status_code == 503


# ── Ansible ─────────────────────────────────────────────────────────────────

@pytest.fixture()
def run_ansible(monkeypatch):
    """Lance un job avec un faux ansible-playbook ; rend (commande, env, résultat)."""
    def run(extra_vars=None, error=None):
        calls, result = [], {}

        def popen(cmd, **kwargs):
            if error:
                raise error
            calls.append((cmd, kwargs['env']))
            return SimpleNamespace(stdout=['ok\n'], returncode=0, wait=lambda: None)
        monkeypatch.setattr(ansible_api.subprocess, 'Popen', popen)
        monkeypatch.setattr(ansible_api.db, 'update_ansible_job', lambda _id, **k: result.update(k))
        ansible_api._run_ansible('j', '- hosts: all', '10.0.0.1', extra_vars or {})
        return calls, result
    return run


def test_playbook_gets_its_hosts(run_ansible):
    calls, result = run_ansible({'version': '2'})
    cmd = calls[0][0]
    assert json.loads(cmd[cmd.index('--extra-vars') + 1]) == {
        'hosts': 'harmony_targets', 'version': '2'}
    assert result == {'status': 'success', 'output': 'ok\n'}


def test_ansible_never_sees_harmony_secrets(run_ansible, monkeypatch):
    monkeypatch.setenv('HARMONY_SECRET_KEY', 'S3CRET')
    monkeypatch.setenv('HARMONY_DATA_DIR', '/donnees')
    env = run_ansible()[0][0][1]
    assert not [k for k in env if k.startswith('HARMONY_')]
    assert 'PATH' in env
    assert 'accept-new' in env['ANSIBLE_SSH_COMMON_ARGS']
    assert '/donnees/known_hosts' in env['ANSIBLE_SSH_COMMON_ARGS']


def test_missing_ansible_is_explained(run_ansible):
    _, result = run_ansible(error=FileNotFoundError('ansible-playbook'))
    assert result['status'] == 'error' and "pas installé" in result['output']


# ── WireGuard ───────────────────────────────────────────────────────────────

def test_wireguard_keys_match():
    from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey
    private, public = wireguard._generate_keys()
    key = X25519PrivateKey.from_private_bytes(base64.b64decode(private))
    assert base64.b64encode(key.public_key().public_bytes_raw()).decode() == public
    assert wireguard._generate_keys()[0] != private


@pytest.mark.parametrize('answer', [OSError('injoignable'), ('', 'wg: not found'), ('erreur', '')])
def test_failed_wireguard_setup_is_not_saved(client, plugins, monkeypatch, answer):
    def ssh(*a):
        if isinstance(answer, Exception):
            raise answer
        return answer
    monkeypatch.setattr(wireguard, '_ssh_exec', ssh)
    r = client.post('/api/clusters/c9/nodes/n9/wireguard/setup', json={'ssh_host': 'h'})
    assert r.status_code == 502
    assert not db.get_wg_server('c9', 'n9')


def test_wireguard_setup(client, plugins, monkeypatch):
    private, public = wireguard._generate_keys()
    monkeypatch.setattr(wireguard, '_ssh_exec',
                        lambda *a: (private if a[-1].startswith('cat ') else f'bla\n{public}\n', ''))
    r = client.post('/api/clusters/c8/nodes/n8/wireguard/setup', json={'ssh_host': 'h'})
    assert r.status_code == 201 and r.get_json()['public_key'] == public
    r = client.post('/api/clusters/c8/nodes/n8/wireguard/peers', json={'name': 'tel'})
    key = r.get_json()['config'].split('PrivateKey = ')[1].split('\n')[0]
    assert len(base64.b64decode(key)) == 32


PEERS = '/api/clusters/c7/nodes/n7/wireguard/peers'


@pytest.fixture()
def wg_server(plugins, monkeypatch):
    """Serveur WireGuard configuré ; rend les commandes reçues, échoue si `wg_server.down`."""
    db.save_wg_server({'id': 's7', 'cluster_id': 'c7', 'node': 'n7', 'ssh_host': 'h', 'ssh_user': 'root',
                       'ssh_password': 'x', 'public_key': 'k', 'private_key': 'k', 'port': 51820,
                       'subnet': '10.8.0.0/24', 'dns': '1.1.1.1', 'status': 'active', 'created_at': ''})
    for peer in db.list_wg_peers('s7'):
        db.delete_wg_peer(peer['id'])
    state = SimpleNamespace(commands=[], down=False)

    def ssh(*args):
        state.commands.append(args[-1])
        if state.down:
            raise OSError('injoignable')
        return '', ''
    monkeypatch.setattr(wireguard, '_ssh_exec', ssh)
    return state


def test_wireguard_peer_refused_by_the_server_is_not_saved(client, wg_server):
    wg_server.down = True
    r = client.post(PEERS, json={'name': 'tel'})
    assert (r.status_code, r.get_json()) == (502, {'error': 'injoignable'})
    assert db.list_wg_peers('s7') == []


def test_wireguard_peer_keeps_showing_until_the_server_removes_it(client, wg_server):
    r = client.post(PEERS, json={'name': 'tel', 'allowed_ips': '10.8.0.3/32, 10.8.0.4/32'})
    assert r.status_code == 201 and 'Address = 10.8.0.3/24' in r.get_json()['config']
    assert 'allowed-ips 10.8.0.3/32,10.8.0.4/32 ' in wg_server.commands[0]
    peer, = db.list_wg_peers('s7')
    wg_server.down = True
    assert client.delete(f"{PEERS}/{peer['id']}").status_code == 502
    assert len(db.list_wg_peers('s7')) == 1
    wg_server.down = False
    assert client.delete(f"{PEERS}/{peer['id']}").status_code == 200
    assert db.list_wg_peers('s7') == []
    assert client.delete(f"{PEERS}/{peer['id']}").status_code == 404


def test_wireguard_start_and_stop_report_failures(client, wg_server):
    url = '/api/clusters/c7/nodes/n7/wireguard/toggle'
    wg_server.down = True
    assert client.post(url, json={'action': 'stop'}).status_code == 502
    assert db.get_wg_server('c7', 'n7')['status'] == 'active'
    wg_server.down = False
    assert client.post(url, json={'action': 'stop'}).status_code == 200
    assert db.get_wg_server('c7', 'n7')['status'] == 'inactive'


@pytest.mark.parametrize('body', [
    {'public_key': 'x; reboot'}, {'allowed_ips': '10.8.0.2/32; reboot'}, {'allowed_ips': ''}, {'allowed_ips': None}])
def test_wireguard_peer_cannot_smuggle_a_command(client, wg_server, body):
    assert client.post(PEERS, json=body).status_code == 400
    assert wg_server.commands == []


def test_wireguard_setup_cannot_smuggle_a_command(client, wg_server):
    r = client.post('/api/clusters/c7/nodes/n7/wireguard/setup', json={'subnet': '$(reboot).0/24'})
    assert r.status_code == 400 and wg_server.commands == []


@pytest.mark.parametrize('code', [0, 1])
def test_failed_ssh_command_is_an_error(monkeypatch, code):
    import paramiko

    class Ssh:
        __enter__ = lambda self: self
        __exit__ = lambda self, *a: None
        set_missing_host_key_policy = connect = lambda self, *a, **k: None

        def exec_command(self, _):
            def stream(text):
                return SimpleNamespace(read=lambda: text, channel=SimpleNamespace(recv_exit_status=lambda: code))
            return None, stream(b'sortie'), stream(b'refus')
    monkeypatch.setattr(paramiko, 'SSHClient', Ssh)
    if code:
        with pytest.raises(RuntimeError, match='refus'):
            wireguard._ssh_exec('h', 'u', 'p', 22, 'wg set')
    else:
        assert wireguard._ssh_exec('h', 'u', 'p', 22, 'wg set') == ('sortie', 'refus')


# ── Base illisible ──────────────────────────────────────────────────────────

@pytest.mark.parametrize('function,url', [
    ('list_change_freezes', '/api/change-freeze'),
    ('get_active_freeze', '/api/change-freeze/active'),
    ('get_active_maintenance', '/api/clusters/c/nodes/n/maintenance'),
    ('list_maintenance_sessions', '/api/clusters/c/maintenance/sessions'),
])
def test_unreadable_is_not_empty(client, monkeypatch, function, url):
    def broken(*_):
        raise RuntimeError('base illisible')
    monkeypatch.setattr(db, function, broken)
    r = client.get(url)
    assert (r.status_code, r.get_json()) == (502, {'error': 'base illisible'})
