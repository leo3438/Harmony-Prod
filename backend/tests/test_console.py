# -*- coding: utf-8 -*-
"""Console VNC : vrais WebSockets côté navigateur et côté (faux) Proxmox."""

import json
import logging
import socket
import ssl
import threading
from types import SimpleNamespace

import pytest
import websocket
from flask import Flask, request
from flask_sock import Sock
from simple_websocket import Client, ConnectionClosed
from werkzeug.serving import make_server

from harmony import db
from harmony.api import console
from harmony.proxmox import manager as mgr

TICKET = 'PVEVNC:65F0+/=&secret'
PATH = '/api/clusters/cv/vms/qemu/100/vncws?node=n1'


def serve(app):
    server = make_server('127.0.0.1', 0, app, threaded=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


@pytest.fixture()
def pve(monkeypatch):
    """Proxmox : donne un ticket, envoie « RFB », puis répète ce qu'il reçoit."""
    app = Flask('faux_proxmox')
    app.config['SOCK_SERVER_OPTIONS'] = {'subprotocols': ['binary']}
    state = SimpleNamespace(seen=[], options={}, closed=threading.Event(), refuse=None)

    @app.before_request
    def refuse():
        return ('refusé', state.refuse) if state.refuse else None

    @Sock(app).route('/api2/json/nodes/<node>/<kind>/<int:vmid>/vncwebsocket')
    def vnc(ws, node, kind, vmid):
        state.seen.append((node, kind, vmid, dict(request.args), request.headers['Authorization']))
        ws.send(b'RFB 003.008\n')
        try:
            while (data := ws.receive()) != b'fin':
                ws.send(data)
        except ConnectionClosed:
            pass
        state.closed.set()
    server = serve(app)

    real = websocket.create_connection

    def connect(url, **options):  # le faux Proxmox n'a pas de certificat
        state.options = options
        return real(url.replace('wss://', 'ws://'), **options)
    monkeypatch.setattr(console.websocket, 'create_connection', connect)
    monkeypatch.setattr(console.trust, 'tls_connect', lambda host, port, timeout: socket.create_connection((host, port)))
    state.client = SimpleNamespace(
        host='127.0.0.1', port=server.port, verify_ssl=False,
        vm_vncproxy=lambda node, kind, vmid: {'port': '5901', 'ticket': TICKET},
        _headers=lambda: {'Authorization': 'PVEAPIToken=a'})
    mgr.register('cv', state.client)
    yield state
    mgr.unregister('cv')
    server.shutdown()


@pytest.fixture()
def open_console(client):  # `client` prépare la base
    db.clear_audit_log()
    app = Flask('console_test')
    console.init_vnc_proxy(app)
    server = serve(app)
    opened = []

    def connect(path=PATH):
        ws = Client(f'ws://127.0.0.1:{server.port}{path}')
        opened.append(ws)
        return ws, json.loads(ws.receive(timeout=10))
    yield connect
    for ws in opened:
        try:
            ws.close()
        except ConnectionClosed:
            pass
    server.shutdown()


def test_relays_both_ways(pve, open_console):
    ws, first = open_console()
    assert first == {'type': 'ready', 'password': TICKET}
    assert ws.receive(timeout=10) == b'RFB 003.008\n'
    ws.send(b'\x00clavier\xff')
    assert ws.receive(timeout=10) == b'\x00clavier\xff'
    assert pve.seen == [('n1', 'qemu', 100, {'port': '5901', 'vncticket': TICKET}, 'PVEAPIToken=a')]


def test_proxmox_end_closes_the_browser(pve, open_console):
    ws, _ = open_console()
    ws.receive(timeout=10)
    ws.send(b'fin')
    # Rien d'autre que la fermeture : son code n'est pas une image
    with pytest.raises(ConnectionClosed):
        ws.receive(timeout=10)


def test_browser_end_closes_proxmox(pve, open_console):
    ws, _ = open_console()
    ws.close()
    assert pve.closed.wait(10)


def test_ticket_stays_out_of_the_logs(pve, open_console, caplog):
    with caplog.at_level(logging.DEBUG):
        ws, _ = open_console()
        ws.receive(timeout=10)
    ours = [r.getMessage() for r in caplog.records if r.name.startswith('harmony')]
    assert any('cv/qemu/100' in m for m in ours)
    assert not any('secret' in m for m in ours)


@pytest.mark.parametrize('path,reason', [
    (PATH.replace('/cv/', '/absent/'), 'non connecté'),
    (PATH.replace('?node=n1', ''), 'invalide'),
    (PATH.replace('qemu', 'access'), 'invalide')])
def test_says_why_it_cannot_open(pve, open_console, path, reason):
    ws, first = open_console(path)
    assert first['type'] == 'error' and reason in first['message']
    with pytest.raises(ConnectionClosed):
        ws.receive(timeout=10)


def test_proxmox_refuses_the_websocket(pve, open_console):
    pve.refuse = 403
    assert open_console()[1] == {'type': 'error', 'message': 'Proxmox a refusé la console (code 403)'}


def test_proxmox_refuses_the_ticket(pve, open_console):
    def refuse(*_):
        raise RuntimeError('Permission check failed')
    pve.client.vm_vncproxy = refuse
    assert 'Permission check failed' in open_console()[1]['message']


def test_proxmox_gives_no_ticket(pve, open_console):
    pve.client.vm_vncproxy = lambda *_: {}
    assert open_console()[1]['message'] == "Proxmox n'a pas donné de ticket VNC"


def test_cluster_without_vnc(open_console):
    mgr.register('docker-vnc', SimpleNamespace())
    try:
        _, first = open_console(PATH.replace('/cv/', '/docker-vnc/'))
    finally:
        mgr.unregister('docker-vnc')
    assert first == {'type': 'error', 'message': "Ce type de cluster n'a pas de console VNC"}


def test_certificate_is_checked_by_an_authority_when_asked(pve, open_console):
    pve.client.verify_ssl = True
    open_console()
    assert pve.options['sslopt']['cert_reqs'] == ssl.CERT_REQUIRED
    assert 'socket' not in pve.options


def test_nothing_is_sent_to_an_impostor(pve, open_console, monkeypatch):
    def refuse(*_):
        raise console.trust.CertificateChanged('identité changée')
    monkeypatch.setattr(console.trust, 'tls_connect', refuse)
    _, first = open_console()
    assert first['type'] == 'error' and 'identité changée' in first['message']
    assert pve.seen == []


def test_audit_log_notes_the_opening(pve, open_console):
    open_console()
    open_console('/api/clusters/inconnu/vms/qemu/1/vncws?node=n1')
    assert [(e['method'], e['path'], e['status']) for e in db.load_audit_log()] == [
        ('VNC', 'inconnu/qemu/1', 502), ('VNC', 'cv/qemu/100', 200)]
    assert TICKET not in str(db.load_audit_log())
