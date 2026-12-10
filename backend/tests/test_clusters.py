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
from test_trust import certificate, https  # noqa: F401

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
    ({'type': 'docker', 'host': 'd', 'tls': True}, lambda c: c.tls is True and c._session.verify is False),
    ({'type': 'aws', 'host': '', 'username': 'k', 'password': 's', 'region': 'eu-west-3'},
     lambda c: c.region == 'eu-west-3'),
    ({'type': 'libvirt', 'host': 'k', 'ssh_key': '-----BEGIN', 'port': 2222},
     lambda c: (c.ssh_key, c.port, c.username) == ('-----BEGIN', 2222, 'root')),
])
def test_other_hypervisors_keep_their_settings(client, pve, monkeypatch, body, check):
    monkeypatch.setattr(clusters, '_try', lambda *_: '')
    assert add(client, **body).status_code == 201
    assert check(clusters._make_client(saved()[0]))  # relu comme au redémarrage


# ── Modifier ─────────────────────────────────────────────────────────────────

def edit(client, cid, **body):
    return client.put(f'/api/clusters/{cid}', json={**BASE, **body})


def test_settings_never_show_a_secret(client, pve):
    cid = add(client, **TOKEN, username='root', password='mdp-ssh').get_json()['id']
    r = client.get(f'/api/clusters/{cid}/settings')
    assert r.get_json()['token_id'] == 'root@pam!harmony' and r.get_json()['username'] == 'root@pam'
    assert r.get_json()['saved_secrets'] == ['password', 'token_secret']
    assert '"abc"' not in r.text and 'mdp-ssh' not in r.text


def test_unknown_cluster(client, pve):
    assert client.get('/api/clusters/rien/settings').status_code == 404
    assert edit(client, 'rien', **TOKEN).status_code == 404


def test_new_token(client, pve):
    cid = add(client, **TOKEN).get_json()['id']
    pve.sent.clear()
    assert edit(client, cid, **{**TOKEN, 'token_secret': 'neuf'}).status_code == 200
    assert pve.sent[0][1]['Authorization'].endswith('=neuf')
    assert saved()[0]['credentials']['token_secret'] == 'neuf'
    assert mgr.get(cid)._headers()['Authorization'].endswith('=neuf')


def test_refused_change_keeps_everything(client, pve):
    cid = add(client, **TOKEN).get_json()['id']
    before, running = saved(), mgr.get(cid)
    pve.error = PveApiError(401, 'invalid token')
    assert edit(client, cid, **{**TOKEN, 'token_secret': 'faux'}).status_code == 400
    assert saved() == before and mgr.get(cid) is running
    pve.error = None


def test_rename_while_the_server_is_down(client, pve):
    cid = add(client, **TOKEN).get_json()['id']
    pve.error = requests.ConnectionError('éteint')
    assert edit(client, cid, token_id=TOKEN['token_id'], name='Nouveau').status_code == 200
    assert (saved()[0]['name'], saved()[0]['credentials']) == ('Nouveau', TOKEN)
    pve.error = None


def test_old_secret_is_not_sent_to_another_server(client, pve):
    cid = add(client, **TOKEN).get_json()['id']
    pve.sent.clear()
    for change in ({'host': 'autre'}, {'port': 9000}, {'verify_ssl': True}):
        assert edit(client, cid, token_id=TOKEN['token_id'], **change).status_code == 400
    assert pve.sent == []
    assert edit(client, cid, **TOKEN, host='autre').status_code == 200
    assert saved()[0]['host'] == 'autre'


def test_switching_between_token_and_password(client, pve):
    cid = add(client, **TOKEN, username='root', password='mdp').get_json()['id']
    assert edit(client, cid, username='root@pam').status_code == 200
    assert saved()[0]['credentials'] == {'username': 'root@pam', 'password': 'mdp'}
    assert saved()[0]['auth_type'] == 'password'
    assert edit(client, cid, token_id='root@pam!x').status_code == 400  # jamais de jeton sans secret
    assert edit(client, cid, **TOKEN).status_code == 200  # utilisateur SSH vidé : mot de passe oublié
    assert saved()[0]['credentials'] == TOKEN


# ── Chiffrement (Hyper-V, Docker) ────────────────────────────────────────────

def hyperv_session(port, verify_ssl=False):
    client = clusters._make_client({'type': 'hyperv', 'host': 'localhost', 'port': port, 'verify_ssl': verify_ssl,
                                    'credentials': {'username': 'D\\u', 'password': 'secret'}})
    return client, client._get_session().protocol.transport


def test_hyperv_uses_https_unless_windows_http_port():
    _, transport = hyperv_session(5986)
    assert transport.endpoint == 'https://localhost:5986/wsman'
    assert transport.session.verify is False  # certificat retenu
    _, transport = hyperv_session(5986, verify_ssl=True)
    assert transport.server_cert_validation == 'validate' and transport.session is None
    _, transport = hyperv_session(5985)
    assert transport.endpoint.startswith('http://') and transport.message_encryption == 'always'


def test_hyperv_password_never_reaches_an_impostor(https):
    trust.tls_connect('localhost', https.port).close()
    https.certificate = https.two
    ok, message = hyperv_session(https.port)[0].ping()
    assert not ok and 'a changé' in message and https.seen == []


def test_docker_without_tls_only_on_this_machine():
    from harmony.plugins.docker_plugin import DockerClient
    ok, message = DockerClient('10.0.0.1', 2375).ping()
    assert not ok and 'TLS' in message
    assert DockerClient('localhost', 2375)._base_url().startswith('http://localhost')


def test_docker_impostor_receives_nothing(https):
    from harmony.plugins.docker_plugin import DockerClient
    docker = DockerClient('localhost', https.port, tls=True)
    assert docker.ping()[0]
    https.certificate, https.seen[:] = https.two, []
    ok, message = docker.ping()
    assert not ok and 'a changé' in message and https.seen == []


def test_docker_client_certificate(tmp_path):
    """Docker n'accepte que les certificats qu'il connaît."""
    import http.server
    import ssl
    import threading
    from harmony.plugins.docker_plugin import DockerClient

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b'{"Version": "29"}')

        def log_message(self, *_):
            pass
    mine = certificate(tmp_path, 'moi')
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(certificate(tmp_path, 'serveur'))
    context.load_verify_locations(mine)
    context.verify_mode = ssl.CERT_REQUIRED
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    server.handle_error = lambda *_: None
    server.socket = context.wrap_socket(server.socket, server_side=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        pem = open(mine).read()
        key, cert = pem[:pem.index('-----BEGIN CERT')], pem[pem.index('-----BEGIN CERT'):]
        port = server.server_address[1]
        assert not DockerClient('localhost', port, tls=True).ping()[0]
        assert DockerClient('localhost', port, tls=True, client_cert=cert, client_key=key).ping()[0]
    finally:
        server.shutdown()


@pytest.mark.parametrize('body', [{'client_cert': 'x', 'client_key': 'y'}, {'client_cert': 'x'}, {'client_key': 'y'}])
def test_bad_client_certificate(client, pve, body):
    assert add(client, type='docker', tls=True, **body).status_code == 400
    assert saved() == []


@pytest.mark.parametrize('key', [paramiko.RSAKey.generate(2048), paramiko.ECDSAKey.generate()])
def test_pasted_ssh_key(key):
    text = io.StringIO()
    key.write_private_key(text)
    assert trust.ssh_key_options(text.getvalue())['pkey'] == key
    assert trust.ssh_key_options('/root/.ssh/id') == {'key_filename': '/root/.ssh/id'}
    with pytest.raises(ValueError):
        trust.ssh_key_options('-----BEGIN n\'importe quoi')
