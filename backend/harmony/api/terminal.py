# -*- coding: utf-8 -*-
"""
Harmony — terminal SSH.

WebSocket /api/terminal/ssh, messages JSON dans les deux sens :

  navigateur → Harmony
    {host, port, username, password, cols, rows}   premier message, obligatoire
    {type: 'input', data}                          frappe clavier
    {type: 'resize', cols, rows}                   taille de la fenêtre

  Harmony → navigateur
    {type: 'connected'}
    {type: 'output', data}
    {type: 'error', message}                       puis fermeture
    {type: 'closed'}                               session SSH terminée

Les identifiants passent dans un message et non dans l'URL, que les serveurs
écrivent dans leurs journaux.
"""

import codecs
import json
import logging
import threading

import paramiko
from flask import g
from flask_sock import Sock
from simple_websocket import ConnectionClosed

from harmony import trust
from harmony.auth.middleware import audit_console

logger = logging.getLogger('harmony.api.terminal')

CREDENTIALS_TIMEOUT = 10
CONNECT_TIMEOUT = 10


class Invalid(ValueError):
    """Message du navigateur inutilisable."""


def _size(msg: dict):
    """(colonnes, lignes), ramenées à des valeurs raisonnables."""
    def clamp(value, default, high):
        ok = isinstance(value, int) and not isinstance(value, bool)
        return max(1, min(value, high)) if ok else default
    return clamp(msg.get('cols'), 80, 1000), clamp(msg.get('rows'), 24, 1000)


def _parse(raw) -> dict:
    try:
        msg = json.loads(raw)
    except (TypeError, ValueError):
        msg = None
    if not isinstance(msg, dict):
        raise Invalid('Message illisible')
    return msg


def _parse_target(raw):
    msg = _parse(raw)
    host, port = msg.get('host'), msg.get('port', 22)
    username, password = msg.get('username'), msg.get('password', '')
    if not all(isinstance(v, str) for v in (host, username, password)) \
            or not host.strip() or not username.strip():
        raise Invalid('Hôte et utilisateur requis')
    if isinstance(port, bool) or not isinstance(port, int) or not 1 <= port <= 65535:
        raise Invalid('Port invalide')
    return host.strip(), port, username.strip(), password, _size(msg)


def _connect(host, port, username, password):
    ssh = trust.ssh_client()
    try:
        ssh.connect(
            hostname=host, port=port, username=username, password=password,
            timeout=CONNECT_TIMEOUT, banner_timeout=CONNECT_TIMEOUT, auth_timeout=CONNECT_TIMEOUT,
            allow_agent=False, look_for_keys=False)
    except paramiko.AuthenticationException:
        ssh.close()
        raise Invalid('Utilisateur ou mot de passe refusé par le serveur') from None
    except trust.HostKeyChanged as e:
        raise Invalid(str(e)) from None
    except Exception as e:
        ssh.close()
        raise Invalid(f'Connexion SSH impossible : {e}') from None
    ssh.get_transport().set_keepalive(30)
    return ssh


def _handle_ssh_session(ws):
    def send(**msg):
        ws.send(json.dumps(msg))

    try:
        raw = ws.receive(timeout=CREDENTIALS_TIMEOUT)
        if raw is None:
            raise Invalid('Identifiants non reçus')
        host, port, username, password, (cols, rows) = _parse_target(raw)
        target = f'{username}@{host}:{port}'
        try:
            ssh = _connect(host, port, username, password)
        except Invalid:
            audit_console('SSH', target, opened=False)
            raise
    except Invalid as e:
        send(type='error', message=str(e))
        return

    who = getattr(g, 'user', None) or {}
    logger.info('[terminal] %s ouvre %s', who.get('username', '?'), target)
    try:
        audit_console('SSH', target, opened=True)
        channel = ssh.invoke_shell(term='xterm-256color', width=cols, height=rows)
        send(type='connected')
        threading.Thread(target=_forward_output, args=(channel, ws, send), daemon=True).start()
        while True:
            # Sans limite de temps : un terminal peut rester inactif
            try:
                msg = _parse(ws.receive())
            except Invalid:
                continue
            if msg.get('type') == 'input' and isinstance(msg.get('data'), str):
                channel.sendall(msg['data'].encode())
            elif msg.get('type') == 'resize':
                channel.resize_pty(*_size(msg))
    except (ConnectionClosed, OSError, paramiko.SSHException):
        pass
    finally:
        ssh.close()
        logger.info('[terminal] %s fermé', target)


def _forward_output(channel, ws, send):
    # Un caractère accentué peut arriver coupé entre deux lectures
    decoder = codecs.getincrementaldecoder('utf-8')('replace')
    try:
        while data := channel.recv(16384):
            if text := decoder.decode(data):
                send(type='output', data=text)
        send(type='closed')
        ws.close()
    except (ConnectionClosed, OSError):
        pass


def init_terminal(app):
    """À appeler après register_blueprints()."""
    @Sock(app).route('/api/terminal/ssh')
    def terminal_ssh(ws):
        _handle_ssh_session(ws)
