# -*- coding: utf-8 -*-
"""Identité des serveurs : retenue à la première connexion, refusée si elle change."""

import datetime
import http.server
import os
import re
import socket
import ssl
import subprocess
import threading
from pathlib import Path

import paramiko
import pytest
import requests
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID

from harmony import db, trust
from harmony.proxmox.client import ProxmoxClient, PveAuthError

BACKEND = Path(__file__).resolve().parent.parent


@pytest.fixture(autouse=True)
def base(app, tmp_path, monkeypatch):
    previous = db.store._db_path
    monkeypatch.setenv('HARMONY_DATA_DIR', str(tmp_path))
    db.init(str(tmp_path))
    yield
    db.store._db_path = previous


def test_no_connection_bypasses_the_check():
    """Toute nouvelle connexion doit passer par harmony/trust.py."""
    forbidden = re.compile(r'AutoAddPolicy|WarningPolicy|paramiko\.SSHClient\(|verify\s*=\s*False'
                           r'|CERT_NONE|_create_unverified|StrictHostKeyChecking=no|starttls\(\)')
    found = [f'{p.name}: {line.strip()}' for p in (BACKEND / 'harmony').rglob('*.py') if p.name != 'trust.py'
             for line in p.read_text().splitlines() if forbidden.search(line)]
    assert found == []


# ── SSH ──────────────────────────────────────────────────────────────────────

KEYS = {'a': paramiko.ECDSAKey.generate(), 'b': paramiko.ECDSAKey.generate(), 'rsa': paramiko.RSAKey.generate(2048)}


class Server(paramiko.ServerInterface):
    def __init__(self, passwords):
        self.passwords = passwords

    def check_auth_password(self, username, password):
        self.passwords.append(password)
        return paramiko.AUTH_SUCCESSFUL


@pytest.fixture()
def sshd():
    """Serveur SSH dont on peut changer la clé."""
    listener = socket.create_server(('127.0.0.1', 0))
    state = type('State', (), {'port': listener.getsockname()[1], 'keys': ['a'], 'passwords': []})

    def serve():
        while True:
            try:
                conn, _ = listener.accept()
            except OSError:
                return
            t = paramiko.Transport(conn)
            for name in state.keys:
                t.add_server_key(KEYS[name])
            try:
                t.start_server(server=Server(state.passwords), event=threading.Event())
            except Exception:
                pass
    threading.Thread(target=serve, daemon=True).start()
    yield state
    listener.close()


def ssh(state, client=None):
    client = client or trust.ssh_client()
    try:
        client.connect('127.0.0.1', state.port, 'root', 'secret', timeout=10,
                       allow_agent=False, look_for_keys=False)
    finally:
        client.close()


def test_ssh_first_contact_then_same_key(sshd):
    ssh(sshd)
    ssh(sshd)
    assert [s['host'] for s in trust.list_ssh()] == [f'[127.0.0.1]:{sshd.port}']
    assert os.stat(trust.known_hosts_path()).st_mode & 0o777 == 0o600


@pytest.mark.parametrize('impostor', ['b', 'rsa'])
def test_ssh_impostor_never_gets_the_password(sshd, impostor):
    ssh(sshd)
    sshd.keys, sshd.passwords[:] = [impostor], []
    with pytest.raises(trust.HostKeyChanged, match='a changé'):
        ssh(sshd)
    assert sshd.passwords == []
    trust.forget_ssh(f'[127.0.0.1]:{sshd.port}')
    ssh(sshd)
    assert sshd.passwords == ['secret']


def test_ssh_second_key_type_is_not_a_change(sshd):
    ssh(sshd)
    sshd.keys = ['a', 'rsa']
    ssh(sshd)


def test_ssh_race_at_first_contact(sshd):
    """Deux premières connexions simultanées ne doivent pas retenir deux identités."""
    first, second = trust.ssh_client(), trust.ssh_client()
    ssh(sshd, first)
    sshd.keys = ['b']
    with pytest.raises(trust.HostKeyChanged):
        ssh(sshd, second)
    assert len(trust.list_ssh()) == 1


def test_ssh_forgetting_keeps_the_others():
    Path(trust.known_hosts_path()).write_text(''.join(
        f'{host} {KEYS["a"].get_name()} {KEYS["a"].get_base64()}\n' for host in ('un', 'deux')) + '# note\n')
    trust.forget_ssh('un')
    assert [s['host'] for s in trust.list_ssh()] == ['deux']
    assert '# note' in Path(trust.known_hosts_path()).read_text()


def test_ssh_fingerprint_matches_openssh(tmp_path):
    Path(trust.known_hosts_path()).write_text(f'un {KEYS["a"].get_name()} {KEYS["a"].get_base64()}\n')
    out = subprocess.run(['ssh-keygen', '-lf', trust.known_hosts_path()], capture_output=True, text=True).stdout
    assert trust.list_ssh()[0]['fingerprint'] in out


# ── TLS ──────────────────────────────────────────────────────────────────────

def certificate(folder, name):
    key = ec.generate_private_key(ec.SECP256R1())
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, 'localhost')])
    now = datetime.datetime.now(datetime.timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(subject).issuer_name(subject).public_key(key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(now - datetime.timedelta(days=1)).not_valid_after(now + datetime.timedelta(days=1))
            .add_extension(x509.SubjectAlternativeName([x509.DNSName('localhost')]), False)
            .add_extension(x509.BasicConstraints(ca=True, path_length=None), True)
            .sign(key, hashes.SHA256()))
    path = folder / f'{name}.pem'
    path.write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                       serialization.NoEncryption()) + cert.public_bytes(serialization.Encoding.PEM))
    return str(path)


@pytest.fixture()
def https(tmp_path):
    """Serveur HTTPS dont on peut changer le certificat."""
    seen = []

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            size = int(self.headers.get('Content-Length', 0))
            seen.append((self.path, self.headers.get('Authorization'), self.rfile.read(size)))
            body = b'{"data": {"version": "9.0", "ticket": "t"}}'
            self.send_response(200)
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        do_POST = do_GET

        def log_message(self, *_):
            pass

    class Tls(http.server.ThreadingHTTPServer):
        def get_request(self):
            sock, address = super().get_request()
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            context.load_cert_chain(state.certificate)
            sock.settimeout(5)
            return context.wrap_socket(sock, server_side=True, do_handshake_on_connect=False), address

        def handle_error(self, *_):
            pass

    server = Tls(('127.0.0.1', 0), Handler)
    state = type('State', (), {'port': server.server_address[1], 'seen': seen})
    state.one, state.two = certificate(tmp_path, 'un'), certificate(tmp_path, 'deux')
    state.certificate = state.one
    state.url = f'https://localhost:{state.port}'
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield state
    server.shutdown()


def fetch(https, session=None):
    return (session or trust.pin(requests.Session())).get(f'{https.url}/x', headers={'Authorization': 'secret'}, timeout=10)


def test_tls_first_contact_then_same_certificate(https):
    session = trust.pin(requests.Session())
    for _ in range(2):
        assert fetch(https, session).status_code == 200
    assert fetch(https).status_code == 200
    assert [(c['host'], c['port']) for c in db.list_trusted_certificates()] == [('localhost', https.port)]


def test_tls_impostor_receives_nothing(https):
    fetch(https)
    https.certificate, https.seen[:] = https.two, []
    for _ in range(2):
        with pytest.raises(trust.CertificateChanged, match='a changé'):
            fetch(https)
    assert https.seen == []
    db.forget_certificate('localhost', https.port)
    assert fetch(https).status_code == 200


def test_tls_renewed_public_certificate_is_accepted(https, monkeypatch):
    fetch(https)
    https.certificate = https.two
    monkeypatch.setenv('REQUESTS_CA_BUNDLE', https.two)
    session = trust.pin(requests.Session())
    session.trust_env = False
    assert fetch(https, session).status_code == 200
    monkeypatch.delenv('REQUESTS_CA_BUNDLE')
    assert fetch(https).status_code == 200  # et retenu


def test_tls_server_down_is_not_a_change():
    with socket.create_server(('127.0.0.1', 0)) as s:
        port = s.getsockname()[1]
    with pytest.raises(requests.exceptions.ConnectionError) as e:
        trust.pin(requests.Session()).get(f'https://127.0.0.1:{port}', timeout=5)
    assert not isinstance(e.value, trust.CertificateChanged)
    assert db.list_trusted_certificates() == []


def test_proxmox_password_never_reaches_an_impostor(https):
    def client():
        return ProxmoxClient('localhost', https.port, username='root@pam', password='secret')
    assert client().ping() == (True, 'PVE 9.0')
    https.certificate, https.seen[:] = https.two, []
    ok, message = client().ping()
    assert not ok and 'a changé' in message
    assert https.seen == []
    with pytest.raises(PveAuthError):
        client().login()


def test_proxmox_can_still_require_an_authority(https):
    ok, _ = ProxmoxClient('localhost', https.port, token_id='t', token_secret='s', verify_ssl=True).ping()
    assert not ok and https.seen == [] and db.list_trusted_certificates() == []


def test_migration_fingerprint(https):
    client = ProxmoxClient('localhost', https.port, token_id='t', token_secret='s')
    fingerprint = client.get_tls_fingerprint()
    assert re.fullmatch(r'([0-9A-F]{2}:){31}[0-9A-F]{2}', fingerprint)
    https.certificate = https.two
    with pytest.raises(trust.CertificateChanged):
        client.get_tls_fingerprint()


def test_xmlrpc(https):
    import xmlrpc.client
    proxy = xmlrpc.client.ServerProxy(f'{https.url}/RPC2', transport=trust.PinnedTransport())
    with pytest.raises(Exception) as e:  # le faux serveur ne parle pas XML
        proxy.login('secret')
    assert not isinstance(e.value, OSError) and b'secret' in https.seen[0][2]
    https.certificate, https.seen[:] = https.two, []
    with pytest.raises(trust.CertificateChanged):
        xmlrpc.client.ServerProxy(f'{https.url}/RPC2', transport=trust.PinnedTransport()).login('secret')
    assert https.seen == []


# ── API ──────────────────────────────────────────────────────────────────────

def test_api_lists_and_forgets(client, https, sshd):
    fetch(https)
    ssh(sshd)
    listed = client.get('/api/trusted-servers').get_json()
    assert len(listed['ssh']) == len(listed['tls']) == 1
    for kind in ('ssh', 'tls'):
        assert client.post('/api/trusted-servers/forget', json={**listed[kind][0], 'kind': kind}).status_code == 200
    assert client.get('/api/trusted-servers').get_json() == {'ssh': [], 'tls': []}


@pytest.mark.parametrize('body', [{}, {'kind': 'ssh'}, {'kind': 'x', 'host': 'a'}, {'kind': 'tls', 'host': 'a'}])
def test_api_refuses_nonsense(client, body):
    assert client.post('/api/trusted-servers/forget', json=body).status_code == 400
