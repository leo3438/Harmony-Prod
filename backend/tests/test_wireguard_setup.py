# -*- coding: utf-8 -*-
"""Reconfigurer WireGuard change le serveur existant, sans en créer un second."""

import sqlite3
from types import SimpleNamespace

import pytest

from harmony import db
from harmony.api import wireguard

SETUP = '/api/clusters/cw/nodes/nw/wireguard/setup'
PEERS = '/api/clusters/cw/nodes/nw/wireguard/peers'


@pytest.fixture()
def node(monkeypatch):
    """Nœud joignable en SSH ; garde ce qu'on lui a envoyé."""
    monkeypatch.setattr(db, 'is_plugin_enabled', lambda _: True)
    _, public = wireguard._generate_keys()
    state = SimpleNamespace(calls=[], public=public)

    def ssh(host, user, password, port, command):
        state.calls.append(SimpleNamespace(host=host, user=user, password=password, command=command))
        return ('', '') if command.startswith('wg set') else (f'{state.public}\n', '')
    monkeypatch.setattr(wireguard, '_ssh_exec', ssh)
    yield state
    with sqlite3.connect(db.store._db_path) as c:
        ids = [r[0] for r in c.execute("SELECT id FROM wireguard_servers WHERE cluster_id='cw'")]
        c.executemany('DELETE FROM wireguard_peers WHERE server_id=?', [(i,) for i in ids])
        c.execute("DELETE FROM wireguard_servers WHERE cluster_id='cw'")


def setup(client, **changes):
    return client.post(SETUP, json={'ssh_host': 'h', 'ssh_password': 'pw', **changes})


def test_first_setup(client, node):
    r = setup(client, subnet='10.20.0.0/16', port=51000)
    assert r.status_code == 201
    body = r.get_json()
    assert body['public_key'] == node.public and 'ssh_password' not in body and 'private_key' not in body
    script = node.calls[0].command
    assert 'Address = 10.20.0.1/16' in script and 'ListenPort = 51000' in script
    assert script.index('systemctl stop') < script.index('cat > /etc/wireguard/wg0.conf')
    assert '[ -s /etc/wireguard/private.key ] ||' in script  # la clé existante est gardée
    assert db.get_wg_server('cw', 'nw')['private_key'] == ''


def test_setup_again_changes_the_same_server(client, node):
    first = setup(client).get_json()
    client.post(PEERS, json={'name': 'tel', 'allowed_ips': '10.8.0.5/32'})
    r = setup(client, port=51999, ssh_password='')
    assert r.status_code == 200 and r.get_json()['id'] == first['id']
    assert db.get_wg_server('cw', 'nw')['port'] == 51999
    with sqlite3.connect(db.store._db_path) as c:
        assert c.execute("SELECT COUNT(*) FROM wireguard_servers WHERE cluster_id='cw'").fetchone()[0] == 1
    last = node.calls[-1]
    assert last.password == 'pw'  # vide : l'ancien
    assert 'PublicKey = ' in last.command and 'AllowedIPs = 10.8.0.5/32' in last.command  # le client reste
    assert len(db.list_wg_peers(first['id'])) == 1


def test_other_account_needs_its_password(client, node):
    setup(client)
    setup(client, ssh_host='autre', ssh_password='')
    assert node.calls[-1].password == ''


def test_new_network_must_hold_the_clients(client, node):
    setup(client)
    client.post(PEERS, json={'name': 'tel', 'allowed_ips': '10.8.0.5/32'})
    calls = len(node.calls)
    r = setup(client, subnet='10.9.0.0/24')
    assert r.status_code == 400 and 'tel' in r.get_json()['error']
    assert len(node.calls) == calls


@pytest.mark.parametrize('change', [
    {'ssh_host': ''}, {'port': 0}, {'port': 70000}, {'port': '51820'}, {'subnet': 'x'},
    {'subnet': 'fd00::/64'}, {'subnet': '10.0.0.0/31'}, {'dns': '1.1.1.1; reboot'}, {'ssh_user': ['root']}])
def test_wrong_settings_are_refused(client, node, change):
    assert setup(client, **change).status_code == 400
    assert node.calls == []


def test_client_must_be_in_the_network(client, node):
    setup(client, subnet='10.20.0.0/16')
    assert client.post(PEERS, json={'allowed_ips': '10.8.0.2/32'}).status_code == 400
    assert client.post(PEERS, json={'allowed_ips': 'fd00::2/128'}).status_code == 400
    r = client.post(PEERS, json={'allowed_ips': '10.20.3.4/32'})
    assert 'Address = 10.20.3.4/16' in r.get_json()['config']


def test_newest_server_is_read(client, node):
    for sid, when in (('old', '2026-01-01'), ('new', '2026-06-01')):
        db.save_wg_server({'id': sid, 'cluster_id': 'cw', 'node': 'nw', 'created_at': when})
    assert db.get_wg_server('cw', 'nw')['id'] == 'new'
