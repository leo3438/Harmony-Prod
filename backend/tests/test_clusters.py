# -*- coding: utf-8 -*-
"""Ajout d'un cluster : identifiants conservés, et rien d'enregistré si la connexion échoue."""

import io

import paramiko
import pytest
import requests

from harmony import db, trust
from harmony.api import clusters
from harmony.proxmox import manager as mgr
from harmony.proxmox.client import PveApiError

BASE = {'name': 'Prod', 'host': '10.0.0.1'}
TOKEN = {'token_id': 'root@pam!harmony', 'token_secret': 'abc'}


@pytest.fixture()
def pve(client, monkeypatch):
    """Faux Proxmox : `pve.sent` note chaque connexion."""
    class Pve:
        nodes, error, sent = [{'type': 'node', 'node': 'n1'}], None, []

    def send(self, method, path, **_):
        Pve.sent.append((self._base_url(), self._headers()))
        if Pve.error:
            raise Pve.error
        r = requests.Response()
        r.status_code = 200
        data = {'/version': '{"version": "9.0"}'}.get(path)
        r._content = f'{{"data": {data or __import__("json").dumps(Pve.nodes)}}}'.encode()
        return r

    def login(self):
        if Pve.error:
            raise Pve.error
        self._ticket = f'ticket-{self._username}-{self._password}'
        return True
    monkeypatch.setattr(clusters.ProxmoxClient, '_send', send)
    monkeypatch.setattr(clusters.ProxmoxClient, 'login', login)
    Pve.sent = []
    yield Pve
    for c in db.load_all_clusters():
        db.delete_cluster(c['id'])
        mgr.unregister(c['id'])


def add(client, **body):
    return client.post('/api/clusters', json={**BASE, **body})


def saved():
    return db.load_all_clusters()


def test_token(client, pve):
    r = add(client, **TOKEN)
    assert r.status_code == 201 and r.get_json()['status'] == 'connected'
    assert pve.sent[0][1] == {'Authorization': 'PVEAPIToken=root@pam!harmony=abc'}
    conf, = saved()
    assert (conf['auth_type'], conf['credentials']) == ('token', TOKEN)
    assert mgr.get(conf['id']).has_api_token()


@pytest.mark.parametrize('username,expected', [('root@pam', 'root@pam'), ('admin@pve', 'admin@pve'),
                                               ('root', 'root@pam'), ('', 'root@pam')])
def test_password(client, pve, username, expected):
    assert add(client, username=username, password='secret').status_code == 201
    assert f'ticket-{expected}-secret' in pve.sent[0][1]['Cookie']
    assert saved()[0]['credentials'] == {'username': expected, 'password': 'secret'}


def test_token_with_a_password_for_ssh(client, pve):
    from harmony.proxmox.ssh_exec import _creds
    assert add(client, **TOKEN, username='root', password='secret').status_code == 201
    assert 'Authorization' in pve.sent[0][1]
    assert _creds(saved()[0]['id']) == ('root', 'secret')


@pytest.mark.parametrize('host,url', [
    ('10.0.0.1', 'https://10.0.0.1:8006/'), ('https://pve.lan:8006/#v1:0', 'https://pve.lan:8006/'),
    ('pve.lan:9000', 'https://pve.lan:9000/'), ('http://pve.lan/', 'https://pve.lan:8006/'),
])
def test_address_pasted_from_the_browser(client, pve, host, url):
    assert add(client, **TOKEN, host=host).status_code == 201
    assert pve.sent[0][0].startswith(url)


@pytest.mark.parametrize('body', [
    {}, {'username': 'root@pam'}, {'token_id': 'root@pam!h'}, {'token_secret': 'abc'},
    {'token_id': 'root@pam', 'token_secret': 'abc'}, {'token_id': 'harmony', 'token_secret': 'abc'},
    {**TOKEN, 'name': ' '}, {**TOKEN, 'host': ''}, {**TOKEN, 'type': 'inconnu'},
    {**TOKEN, 'port': 'abc'}, {**TOKEN, 'port': 70000}, {'username': 'root', 'password': 5},
    {'type': 'vmware', 'username': 'a'}, {'type': 'libvirt', 'username': 'root'}, {'type': 'aws', 'username': 'a'},
])
def test_incomplete_form_is_refused(client, pve, body):
    r = add(client, **body)
    assert r.status_code == 400 and r.get_json()['error']
    assert saved() == [] and pve.sent == []


@pytest.mark.parametrize('error,message', [
    (PveApiError(401, 'invalid token'), 'invalid token'),
    (requests.ConnectionError('injoignable'), 'injoignable'),
    (requests.exceptions.SSLError('[SSL: CERTIFICATE_VERIFY_FAILED] x'), 'décocher'),
    (trust.CertificateChanged("L'identité a changé"), 'identité'),
])
def test_failed_connection_saves_nothing(client, pve, error, message):
    pve.error = error
    r = add(client, **TOKEN)
    assert r.status_code == 400 and message in r.get_json()['error']
    assert saved() == []


def test_token_without_rights_is_explained(client, pve):
    pve.nodes = []
    r = add(client, **TOKEN)
    assert r.status_code == 400 and 'rôle' in r.get_json()['error']
    assert saved() == []


def test_existing_cluster_cannot_be_overwritten(client, pve):
    first = add(client, **TOKEN).get_json()['id']
    assert add(client, **TOKEN, id=first, name='Autre').get_json()['id'] != first
    assert len(saved()) == 2


def test_remove(client, pve):
    cid = add(client, **TOKEN).get_json()['id']
    assert client.delete(f'/api/clusters/{cid}').status_code == 200
    assert saved() == [] and mgr.get(cid) is None


@pytest.mark.parametrize('body,check', [
    ({'type': 'docker', 'host': 'd', 'tls': True}, lambda c: c.tls is True),
    ({'type': 'aws', 'host': '', 'username': 'k', 'password': 's', 'region': 'eu-west-3'},
     lambda c: c.region == 'eu-west-3'),
    ({'type': 'libvirt', 'host': 'k', 'ssh_key': '-----BEGIN', 'port': 2222},
     lambda c: (c.ssh_key, c.port, c.username) == ('-----BEGIN', 2222, 'root')),
])
def test_other_hypervisors_keep_their_settings(client, pve, monkeypatch, body, check):
    monkeypatch.setattr(clusters, '_try', lambda *_: '')
    assert add(client, **body).status_code == 201
    assert check(clusters._make_client(saved()[0]))  # relu comme au redémarrage


@pytest.mark.parametrize('key', [paramiko.RSAKey.generate(2048), paramiko.ECDSAKey.generate()])
def test_pasted_ssh_key(key):
    text = io.StringIO()
    key.write_private_key(text)
    assert trust.ssh_key_options(text.getvalue())['pkey'] == key
    assert trust.ssh_key_options('/root/.ssh/id') == {'key_filename': '/root/.ssh/id'}
    with pytest.raises(ValueError):
        trust.ssh_key_options('-----BEGIN n\'importe quoi')
