# -*- coding: utf-8 -*-
"""
ArmonyProx — Terminal WebSocket SSH.

Utilise flask-sock pour relayer stdin/stdout via paramiko.

GET       /api/terminal/test   — vérifie la disponibilité SSH
WebSocket /api/terminal/ssh    — connexion SSH interactive

Initialisation : appeler init_terminal(app) dans app.py après register_blueprints().
"""

import json
import logging
import threading

from flask import Blueprint, jsonify

logger = logging.getLogger('armony.api.terminal')
bp = Blueprint('terminal', __name__)


# Vérification des dépendances optionnelles
try:
    from flask_sock import Sock
    _FLASK_SOCK_AVAILABLE = True
except ImportError:
    _FLASK_SOCK_AVAILABLE = False
    logger.warning('[terminal] flask-sock non installé — WebSocket SSH désactivé (pip install flask-sock)')

try:
    import paramiko
    _PARAMIKO_AVAILABLE = True
except ImportError:
    _PARAMIKO_AVAILABLE = False
    logger.warning('[terminal] paramiko non installé — WebSocket SSH désactivé (pip install paramiko)')


@bp.route('/api/terminal/test', methods=['GET'])
def terminal_test():
    """Vérifie que les dépendances SSH sont disponibles."""
    return jsonify({
        'flask_sock': _FLASK_SOCK_AVAILABLE,
        'paramiko': _PARAMIKO_AVAILABLE,
        'ssh_available': _FLASK_SOCK_AVAILABLE and _PARAMIKO_AVAILABLE,
    })


def _handle_ssh_session(ws):
    """
    Gère une session SSH WebSocket.
    Premier message attendu : JSON {host, port, username, password}
    Puis relaie stdin/stdout entre le WebSocket et le canal SSH.
    """
    if not (_FLASK_SOCK_AVAILABLE and _PARAMIKO_AVAILABLE):
        ws.send(json.dumps({'error': 'Dépendances SSH manquantes (flask-sock, paramiko)'}))
        return

    # Réception des credentials dans le premier message
    try:
        raw = ws.receive(timeout=10)
        if raw is None:
            return
        creds = json.loads(raw)
    except Exception as e:
        ws.send(json.dumps({'error': f'Erreur lecture credentials: {e}'}))
        return

    host = creds.get('host', '').strip()
    port = int(creds.get('port', 22))
    username = creds.get('username', '').strip()
    password = creds.get('password', '')

    if not host or not username:
        ws.send(json.dumps({'error': 'host et username requis'}))
        return

    # Connexion SSH via paramiko
    ssh_client = paramiko.SSHClient()
    ssh_client.set_missing_host_key_policy(paramiko.AutoAddPolicy())

    try:
        ssh_client.connect(
            hostname=host,
            port=port,
            username=username,
            password=password,
            timeout=10,
            allow_agent=False,
            look_for_keys=False,
        )
    except paramiko.AuthenticationException:
        ws.send(json.dumps({'error': 'Authentification SSH refusée'}))
        return
    except Exception as e:
        ws.send(json.dumps({'error': f'Connexion SSH impossible: {e}'}))
        return

    # Ouvrir un canal pseudo-terminal interactif
    channel = ssh_client.invoke_shell(term='xterm', width=220, height=50)
    channel.setblocking(False)

    ws.send(json.dumps({'status': 'connected', 'host': host}))

    stop_event = threading.Event()

    def _read_ssh():
        """Thread : lit le canal SSH et envoie au WebSocket."""
        try:
            while not stop_event.is_set():
                if channel.recv_ready():
                    data = channel.recv(4096)
                    if not data:
                        break
                    ws.send(data.decode('utf-8', errors='replace'))
                elif channel.exit_status_ready():
                    break
                else:
                    stop_event.wait(0.05)
        except Exception:
            pass
        finally:
            stop_event.set()

    reader = threading.Thread(target=_read_ssh, daemon=True)
    reader.start()

    # Thread principal : reçoit du WebSocket et envoie au canal SSH
    try:
        while not stop_event.is_set():
            try:
                msg = ws.receive(timeout=30)
                if msg is None:
                    break
                channel.send(msg)
            except Exception:
                break
    finally:
        stop_event.set()
        reader.join(timeout=2)
        channel.close()
        ssh_client.close()
        logger.info(f'[terminal] Session SSH fermée: {username}@{host}:{port}')


def init_terminal(app):
    """
    Attache le WebSocket SSH à l'application Flask.
    Doit être appelé dans app.py après register_blueprints().
    """
    if not _FLASK_SOCK_AVAILABLE:
        logger.warning('[terminal] flask-sock absent — route WebSocket SSH non enregistrée')
        return

    sock = Sock(app)

    @sock.route('/api/terminal/ssh')
    def terminal_ssh(ws):
        """WebSocket SSH : reçoit {host, port, username, password} puis relaie stdin/stdout."""
        _handle_ssh_session(ws)
