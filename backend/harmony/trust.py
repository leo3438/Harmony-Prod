# -*- coding: utf-8 -*-
"""
Harmony — identité des serveurs (clés SSH et certificats TLS).

Proxmox et la plupart des serveurs internes s'identifient par une clé qu'aucune
autorité ne garantit. Harmony retient donc celle de la première connexion, puis
refuse de se connecter si elle change : le serveur a été réinstallé, ou quelqu'un
intercepte la connexion. Un admin tranche dans Paramètres.

Les clés SSH sont dans known_hosts (partagé avec Ansible), les certificats en base.
"""

import base64
import hashlib
import http.client
import io
import os
import socket
import ssl
import tempfile
import threading
import xmlrpc.client
from urllib.parse import urlsplit

import certifi
import paramiko
import requests
from paramiko.hostkeys import HostKeyEntry

from harmony import db

_lock = threading.Lock()


def _changed(host: str) -> str:
    return (f"L'identité de {host} a changé : serveur réinstallé, ou connexion interceptée. "
            'Si ce changement est normal, oublier son ancienne identité dans Paramètres.')


# ── SSH ──────────────────────────────────────────────────────────────────────

class HostKeyChanged(paramiko.SSHException):
    pass


def known_hosts_path() -> str:
    return os.path.join(os.path.abspath(os.environ.get('HARMONY_DATA_DIR', './data')), 'known_hosts')


def _known_hosts() -> paramiko.HostKeys:
    keys = paramiko.HostKeys()
    if os.path.exists(known_hosts_path()):
        keys.load(known_hosts_path())
    return keys


class _TrustFirstKey(paramiko.MissingHostKeyPolicy):
    def missing_host_key(self, client, hostname, key):
        with _lock:
            # Relire : une autre connexion a pu l'ajouter entre-temps
            known = _known_hosts().lookup(hostname)
            if known is not None:
                if known.get(key.get_name()) != key:
                    raise HostKeyChanged(_changed(hostname))
                return
            fd = os.open(known_hosts_path(), os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
            with os.fdopen(fd, 'w') as f:
                f.write(f'{hostname} {key.get_name()} {key.get_base64()}\n')


class _Client(paramiko.SSHClient):
    def connect(self, *args, **kwargs):
        try:
            return super().connect(*args, **kwargs)
        except paramiko.BadHostKeyException as e:
            self.close()
            raise HostKeyChanged(_changed(e.hostname)) from None


def ssh_client() -> paramiko.SSHClient:
    """SSHClient qui vérifie l'identité du serveur. À utiliser partout."""
    client = _Client()
    if os.path.exists(known_hosts_path()):
        client.load_host_keys(known_hosts_path())
    client.set_missing_host_key_policy(_TrustFirstKey())
    return client


def ssh_key_options(key: str) -> dict:
    """Arguments de `connect` pour une clé privée : son contenu, ou le chemin d'un fichier."""
    if '-----BEGIN' not in key:
        return {'key_filename': key}
    for kind in (paramiko.Ed25519Key, paramiko.ECDSAKey, paramiko.RSAKey):
        try:
            return {'pkey': kind.from_private_key(io.StringIO(key.strip() + '\n'))}
        except paramiko.PasswordRequiredException:
            raise
        except Exception:
            continue
    raise ValueError('Clé SSH illisible')


def list_ssh() -> list:
    """[{host, type, fingerprint}]"""
    found = []
    for host, keys in _known_hosts().items():
        for kind, key in keys.items():
            digest = base64.b64encode(hashlib.sha256(key.asbytes()).digest()).decode().rstrip('=')
            found.append({'host': host, 'type': kind, 'fingerprint': f'SHA256:{digest}'})
    return found


def forget_ssh(host: str):
    with _lock:
        path = known_hosts_path()
        if not os.path.exists(path):
            return
        with open(path) as f:
            lines = f.readlines()
        kept = []
        for number, line in enumerate(lines):
            try:
                entry = HostKeyEntry.from_line(line, number)
            except Exception:  # ligne illisible : ne pas y toucher
                entry = None
            if entry is None or host not in entry.hostnames:
                kept.append(line)
        temporary = path + '.tmp'
        fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, 'w') as f:
            f.writelines(kept)
        os.replace(temporary, path)


# ── TLS ──────────────────────────────────────────────────────────────────────

class CertificateChanged(requests.exceptions.SSLError):
    pass


def verified_context() -> ssl.SSLContext:
    """Certificat garanti par une autorité reconnue, au bon nom."""
    return ssl.create_default_context(cafile=os.environ.get('REQUESTS_CA_BUNDLE') or certifi.where())


def _handshake(host: str, port: int, timeout: float, context: ssl.SSLContext) -> ssl.SSLSocket:
    raw = socket.create_connection((host, port), timeout=timeout)
    try:
        return context.wrap_socket(raw, server_hostname=host)
    except BaseException:
        raw.close()
        raise


def _fingerprint(sock: ssl.SSLSocket) -> str:
    return hashlib.sha256(sock.getpeercert(binary_form=True)).hexdigest()


def _vouched_by_authority(host: str, port: int, timeout: float, fingerprint: str) -> bool:
    """Un certificat public renouvelé (Let's Encrypt) change normalement."""
    try:
        with _handshake(host, port, timeout, verified_context()) as sock:
            return _fingerprint(sock) == fingerprint
    except OSError:
        return False


# À n'utiliser qu'avec check_peer, avant d'envoyer quoi que ce soit
UNVERIFIED = ssl.CERT_NONE


def check_peer(host: str, port: int, sock: ssl.SSLSocket, timeout: float = 10):
    """CertificateChanged si le serveur au bout de cette connexion n'est pas celui qu'on connaît."""
    host, fingerprint = host.lower(), _fingerprint(sock)
    if db.trust_certificate(host, port, fingerprint) != fingerprint:
        if not _vouched_by_authority(host, port, timeout, fingerprint):
            raise CertificateChanged(_changed(f'{host}:{port}'))
        db.replace_certificate(host, port, fingerprint)


def tls_connect(host: str, port: int, timeout: float = 10) -> ssl.SSLSocket:
    """Connexion TLS à un serveur dont l'identité est vérifiée. CertificateChanged sinon."""
    context = ssl.create_default_context()
    context.check_hostname = False
    context.verify_mode = UNVERIFIED
    sock = _handshake(host, port, timeout, context)
    try:
        check_peer(host, port, sock, timeout)
    except BaseException:
        sock.close()
        raise
    return sock


def tls_fingerprint(host: str, port: int, timeout: float = 5) -> str:
    """Empreinte SHA-256 vérifiée, au format de Proxmox (AA:BB:…)."""
    with tls_connect(host, port, timeout) as sock:
        digest = _fingerprint(sock).upper()
    return ':'.join(digest[i:i + 2] for i in range(0, len(digest), 2))


def _target(url: str):
    parts = urlsplit(url)
    return parts.hostname.lower(), parts.port or 443


class _PinnedAdapter(requests.adapters.HTTPAdapter):
    """N'envoie rien à un serveur HTTPS dont le certificat n'est pas celui retenu."""

    def __init__(self, context: ssl.SSLContext = None):
        self._context = context
        super().__init__()

    def init_poolmanager(self, *args, **kwargs):
        if self._context:
            kwargs['ssl_context'] = self._context
        super().init_poolmanager(*args, **kwargs)

    def build_connection_pool_key_attributes(self, request, verify, cert=None):
        host_params, pool_kwargs = super().build_connection_pool_key_attributes(request, verify, cert)
        pool_kwargs['assert_fingerprint'] = db.get_trusted_certificate(*_target(request.url))
        return host_params, pool_kwargs

    @staticmethod
    def _check(host, port):
        try:
            tls_connect(host, port).close()
        except CertificateChanged:
            raise
        except OSError as e:
            raise requests.exceptions.ConnectionError(f'{host}:{port} : {e}') from e

    def send(self, request, **kwargs):
        host, port = _target(request.url)
        pinned = db.get_trusted_certificate(host, port)
        if pinned is None:
            self._check(host, port)
            return super().send(request, **kwargs)
        try:
            return super().send(request, **kwargs)
        except requests.exceptions.SSLError:
            # Refusé avant tout envoi : certificat changé, ou simplement renouvelé ?
            self._check(host, port)
            if db.get_trusted_certificate(host, port) == pinned:
                raise
            return super().send(request, **kwargs)


def pin(session: requests.Session, client_context: ssl.SSLContext = None) -> requests.Session:
    """Session pour des serveurs internes, au certificat retenu plutôt que garanti."""
    session.verify = False
    session.mount('https://', _PinnedAdapter(client_context))
    return session


def client_context(certificate: str, key: str) -> ssl.SSLContext:
    """Pour s'identifier par un certificat (texte PEM). À passer à `pin`. ValueError s'il est illisible."""
    context = ssl.create_default_context()
    context.check_hostname = False
    context.verify_mode = UNVERIFIED
    # Python ne sait lire la clé que dans un fichier : privé, et aussitôt effacé
    with tempfile.NamedTemporaryFile('w', suffix='.pem') as f:
        f.write(f'{certificate.strip()}\n{key.strip()}\n')
        f.flush()
        try:
            context.load_cert_chain(f.name, password='')  # sinon une clé protégée attendrait une saisie
        except (OSError, ValueError):
            raise ValueError('Certificat client ou clé illisible (une clé protégée par mot de passe '
                             "n'est pas acceptée)") from None
    return context


class _PinnedConnection(http.client.HTTPSConnection):
    def connect(self):
        timeout = self.timeout if isinstance(self.timeout, (int, float)) else 30
        self.sock = tls_connect(self.host, self.port, timeout)


class PinnedTransport(xmlrpc.client.SafeTransport):
    """La même chose pour XML-RPC."""

    def make_connection(self, host):
        if self._connection and host == self._connection[0]:
            return self._connection[1]
        chost, self._extra_headers, _ = self.get_host_info(host)
        self._connection = host, _PinnedConnection(chost)
        return self._connection[1]
