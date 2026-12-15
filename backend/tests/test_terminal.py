"""Terminal SSH : vrai WebSocket d'un côté, vrai serveur SSH (local) de l'autre."""

import json
import logging
import socket
import threading

import paramiko
import pytest
from flask import Flask
from simple_websocket import Client, ConnectionClosed
from werkzeug.serving import make_server

from conftest import close_websocket
from harmony import db
from harmony.api.nodes import terminal

PASSWORD = 'secret-ssh'


class Ssh(paramiko.ServerInterface):
    """Petit serveur : répète ce qu'on tape, et connaît « exit » et « cut »."""

    def __init__(self, state):
        self.state = state

    def check_auth_password(self, username, password):
        return paramiko.AUTH_SUCCESSFUL if password == PASSWORD else paramiko.AUTH_FAILED

    def check_channel_request(self, kind, chanid):
        return paramiko.OPEN_SUCCEEDED

    def check_channel_pty_request(self, channel, term, width, height, *rest):
        self.state['size'] = (width, height)
        return True

    def check_channel_window_change_request(self, channel, width, height, *rest):
        self.state['size'] = (width, height)
        channel.sendall(b'resized')
        return True

    def check_channel_shell_request(self, channel):
        threading.Thread(target=self.shell, args=(channel,), daemon=True).start()
        return True

    def shell(self, channel):
        channel.sendall('prêt$ '.encode())
        while data := channel.recv(1024):
            if data == b'exit':
                break
            if data == b'cut':   # « é » coupé en deux
                channel.sendall(b'\xc3')
                import time
                time.sleep(0.1)
                data = b'\xa9!'
            channel.sendall(data)
        self.state['closed'].set()
        channel.close()


@pytest.fixture(scope='module')
def host_key():
    return paramiko.RSAKey.generate(2048)


@pytest.fixture()
def ssh(host_key):
    listener = socket.create_server(('127.0.0.1', 0))
    state = {'port': listener.getsockname()[1], 'closed': threading.Event(), 'transports': []}

    def serve():
        while True:
            try:
                conn, _ = listener.accept()
            except OSError:
                return
            t = paramiko.Transport(conn)
            t.add_server_key(host_key)
            state['transports'].append(t)
            t.start_server(server=Ssh(state), event=threading.Event())
    threading.Thread(target=serve, daemon=True).start()
    yield state
    listener.close()
    for t in state['transports']:
        t.close()


@pytest.fixture()
def ws_open(client):  # `client` prépare la base
    db.clear_audit_log()
    app = Flask('terminal_test')
    terminal.init_terminal(app)
    server = make_server('127.0.0.1', 0, app, threaded=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    opened = []

    def connect():
        ws = Client(f'ws://127.0.0.1:{server.port}/api/terminal/ssh')
        opened.append(ws)
        return ws
    yield connect
    for ws in opened:
        close_websocket(ws)
    server.shutdown()


def receive(ws):
    raw = ws.receive(timeout=10)
    assert raw is not None, 'aucune réponse'
    return json.loads(raw)


def output_until(ws, text):
    seen = ''
    while text not in seen:
        msg = receive(ws)
        assert msg['type'] == 'output'
        seen += msg['data']
    return seen


def login(ws, ssh, **kw):
    ws.send(json.dumps({'host': '127.0.0.1', 'port': ssh['port'], 'username': 'root',
                        'password': PASSWORD, 'cols': 100, 'rows': 30, **kw}))
    return receive(ws)


@pytest.fixture()
def session(ws_open, ssh):
    ws = ws_open()
    assert login(ws, ssh) == {'type': 'connected'}
    output_until(ws, 'prêt$ ')
    return ws


def test_types_and_reads(session, ssh):
    assert ssh['size'] == (100, 30)
    session.send(json.dumps({'type': 'input', 'data': 'écho'}))
    output_until(session, 'écho')


def test_split_character_is_not_broken(session):
    session.send(json.dumps({'type': 'input', 'data': 'cut'}))
    assert output_until(session, '!') == 'é!'


def test_resize(session, ssh):
    session.send(json.dumps({'type': 'resize', 'cols': 120, 'rows': 40}))
    output_until(session, 'resized')
    assert ssh['size'] == (120, 40)


def test_bad_messages_do_not_end_the_session(session):
    for raw in ('pas du json', '[]', '{"type":"input"}', '{"type":"input","data":5}', '{}'):
        session.send(raw)
    session.send(json.dumps({'type': 'input', 'data': 'ok'}))
    output_until(session, 'ok')


def test_remote_exit_is_announced(session):
    session.send(json.dumps({'type': 'input', 'data': 'exit'}))
    assert receive(session) == {'type': 'closed'}
    with pytest.raises(ConnectionClosed):
        session.receive(timeout=10)


def test_closing_the_tab_closes_ssh(session, ssh):
    session.close()
    assert ssh['closed'].wait(10)


def test_wrong_password(ws_open, ssh):
    msg = login(ws_open(), ssh, password='faux')
    assert msg['type'] == 'error' and 'refusé' in msg['message']


def test_unreachable_server(ws_open, ssh):
    free = socket.create_server(('127.0.0.1', 0))
    port = free.getsockname()[1]
    free.close()
    msg = login(ws_open(), ssh, port=port)
    assert msg['type'] == 'error' and 'impossible' in msg['message']


@pytest.mark.parametrize('raw', [
    'x', '[]', '{}', '{"host":"h"}', '{"host":" ","username":"u"}', '{"host":5,"username":"u"}',
    '{"host":"h","username":"u","port":"22"}', '{"host":"h","username":"u","port":0}',
    '{"host":"h","username":"u","password":null}'])
def test_bad_credentials_message(ws_open, raw):
    ws = ws_open()
    ws.send(raw)
    assert receive(ws)['type'] == 'error'


def test_silent_browser_is_dropped(ws_open, monkeypatch):
    monkeypatch.setattr(terminal, 'CREDENTIALS_TIMEOUT', 0.1)
    assert receive(ws_open())['type'] == 'error'


def test_idle_terminal_stays_open(client):
    """L'ancien terminal se fermait après 30 s sans frappe : receive() ne doit pas expirer."""
    timeouts = []

    class Ws:
        def receive(self, timeout=None):
            timeouts.append(timeout)
            if len(timeouts) == 1:
                return json.dumps({'host': 'h', 'username': 'u'})
            raise ConnectionClosed()

        def send(self, _):
            pass

    with pytest.MonkeyPatch.context() as mp:
        from unittest.mock import MagicMock
        ssh = MagicMock()
        ssh.invoke_shell.return_value.recv.return_value = b''
        Ws.close = lambda self: None
        mp.setattr(terminal, '_connect', lambda *a: ssh)
        with Flask('x').test_request_context():
            terminal._handle_ssh_session(Ws())
        ssh.close.assert_called_once()
    assert timeouts == [terminal.CREDENTIALS_TIMEOUT, None]


def test_password_is_never_logged(ws_open, ssh, caplog):
    caplog.set_level(logging.DEBUG)
    login(ws_open(), ssh)
    login(ws_open(), ssh, password='mauvais-mdp')
    assert PASSWORD not in caplog.text and 'mauvais-mdp' not in caplog.text


def audit():
    return [(e['method'], e['path'], e['status']) for e in db.load_audit_log()]


def test_audit_log_notes_the_opening(session, ssh):
    session.send(json.dumps({'type': 'input', 'data': 'mot-tapé\n'}))
    output_until(session, 'mot-tapé')
    assert audit() == [('SSH', f"root@127.0.0.1:{ssh['port']}", 200)]
    assert PASSWORD not in str(db.load_audit_log()) and 'mot-tapé' not in str(db.load_audit_log())


def test_audit_log_notes_the_refusal(ws_open, ssh):
    login(ws_open(), ssh, password='faux', username='root\ud800')
    (method, path, status), = audit()
    assert (method, status) == ('SSH', 502) and path.endswith(f"@127.0.0.1:{ssh['port']}")



def test_closing_after_the_server_closed_does_not_fail(ws_open, ssh):
    """5.10 : le serveur a fermé, mais close() croit encore la connexion ouverte."""
    ws = ws_open()
    login(ws, ssh)
    ws.send(json.dumps({'type': 'input', 'data': 'exit'}))
    ws.thread.join(10)            # le fil de lecture a vu la fermeture et fermé le socket
    assert not ws.thread.is_alive() and ws.sock.fileno() == -1
    ws.connected = True           # l'instant de la course : close() ne l'a pas encore vu
    with pytest.raises(Exception):
        ws.close()                # ce que faisait le nettoyage des tests
    ws.connected = True
    close_websocket(ws)


@pytest.mark.parametrize('error', [OSError(9, 'Bad file descriptor'), BrokenPipeError()])
def test_closing_on_a_socket_already_closed_does_not_fail(error):
    """Seconde forme de la course : la trame est prête, le socket vient d'être fermé."""
    class Ws:
        def close(self):
            raise error
    close_websocket(Ws())
