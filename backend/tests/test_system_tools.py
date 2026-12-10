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
