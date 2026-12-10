# -*- coding: utf-8 -*-
"""
Harmony — console VNC des VM et conteneurs.

WebSocket /api/clusters/<id>/vms/<type>/<vmid>/vncws?node=<node>

  Harmony → navigateur, premier message (JSON)
    {type: 'ready', password}    la suite est du VNC brut, dans les deux sens
    {type: 'error', message}     puis fermeture

Harmony demande lui-même le ticket à Proxmox : il ne passe dans aucune URL de
Harmony, que les serveurs écrivent dans leurs journaux.
"""

import json
import logging
import os
import socket
import ssl
import threading
from urllib.parse import quote, urlencode

import certifi
import websocket
from flask import Blueprint, g, jsonify, request
from flask_sock import Sock
from simple_websocket import ConnectionClosed

from harmony import trust
from harmony.auth.middleware import audit_console
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.api.console')
bp = Blueprint('console', __name__, url_prefix='/api/clusters')

CONNECT_TIMEOUT = 10


class Unavailable(Exception):
    """Console impossible à ouvrir ; le message est montré à l'utilisateur."""


@bp.route('/<cluster_id>/nodes/<node>/qemu/<int:vmid>/screenshot', methods=['GET'])
def vm_screenshot(cluster_id, node, vmid):
    """Pas encore possible."""
    return jsonify({'error': "Proxmox ne permet pas la capture d'écran par son API"}), 501


def _tls_options(client) -> dict:
    """Même vérification du certificat que pour le reste de l'API Proxmox."""
    if not client.verify_ssl:
        sock = trust.tls_connect(client.host, client.port, CONNECT_TIMEOUT)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE, 1)
        return {'socket': sock}
    return {'sslopt': {'cert_reqs': ssl.CERT_REQUIRED,
                       'ca_certs': os.environ.get('REQUESTS_CA_BUNDLE') or certifi.where()}}


def _close(tls: dict):
    if 'socket' in tls:
        tls['socket'].close()


def _open(cluster_id: str, vm_type: str, vmid: int, node: str):
    """(WebSocket vers Proxmox, mot de passe VNC)."""
    if vm_type not in ('qemu', 'lxc') or not node:
        raise Unavailable('VM ou nœud invalide')
    client = mgr.get(cluster_id)
    if not client:
        raise Unavailable(f'Cluster {cluster_id} non connecté')
    if not hasattr(client, 'vm_vncproxy'):
        raise Unavailable("Ce type de cluster n'a pas de console VNC")
    tls = {}
    try:
        tls = _tls_options(client)
        proxy = client.vm_vncproxy(node, vm_type, vmid)
        params = urlencode({'port': proxy['port'], 'vncticket': proxy['ticket']})
        pve = websocket.create_connection(
            f'wss://{client.host}:{client.port}/api2/json/nodes/{quote(node, safe="")}'
            f'/{vm_type}/{vmid}/vncwebsocket?{params}',
            timeout=CONNECT_TIMEOUT,
            header=[f'{k}: {v}' for k, v in client._headers().items()],
            subprotocols=['binary'],
            # Se rendre compte que Proxmox a disparu
            sockopt=[(socket.SOL_SOCKET, socket.SO_KEEPALIVE, 1)],
            enable_multithread=True,
            **tls,
        )
    except websocket.WebSocketBadStatusException as e:
        _close(tls)
        raise Unavailable(f'Proxmox a refusé la console (code {e.status_code})') from None
    except KeyError:
        _close(tls)
        raise Unavailable("Proxmox n'a pas donné de ticket VNC") from None
    except Exception as e:
        _close(tls)
        raise Unavailable(f'Console indisponible : {e}') from None
    pve.settimeout(None)  # un écran peut rester immobile longtemps
    return pve, proxy['ticket']


def _handle_vnc(ws, cluster_id, vm_type, vmid, node):
    target = f'{cluster_id}/{vm_type}/{vmid}'
    try:
        pve, password = _open(cluster_id, vm_type, vmid, node)
    except Unavailable as e:
        logger.warning('[console] %s : %s', target, e)
        audit_console('VNC', target, opened=False)
        ws.send(json.dumps({'type': 'error', 'message': str(e)}))
        return

    who = getattr(g, 'user', None) or {}
    logger.info('[console] %s ouvre %s', who.get('username', '?'), target)
    try:
        audit_console('VNC', target, opened=True)
        ws.send(json.dumps({'type': 'ready', 'password': password}))
        threading.Thread(target=_forward_screen, args=(pve, ws), daemon=True).start()
        while True:
            data = ws.receive()
            if isinstance(data, bytes):
                pve.send_binary(data)
    except (ConnectionClosed, OSError, websocket.WebSocketException):
        pass
    finally:
        try:
            pve.sock.shutdown(socket.SHUT_RDWR)  # réveille la lecture en cours
        except (OSError, AttributeError):
            pass
        pve.shutdown()
        logger.info('[console] %s fermée', target)


def _forward_screen(pve, ws):
    try:
        while True:
            opcode, data = pve.recv_data()
            if opcode == websocket.ABNF.OPCODE_CLOSE:
                break
            ws.send(bytes(data))
    except (ConnectionClosed, OSError, websocket.WebSocketException):
        pass
    finally:
        try:
            ws.close()
        except (ConnectionClosed, OSError):
            pass


def init_vnc_proxy(app):
    """À appeler après register_blueprints()."""
    @Sock(app).route('/api/clusters/<cluster_id>/vms/<vm_type>/<int:vmid>/vncws')
    def vnc_ws_proxy(ws, cluster_id, vm_type, vmid):
        _handle_vnc(ws, cluster_id, vm_type, vmid, request.args.get('node', '').strip())
