# -*- coding: utf-8 -*-
"""WebSocket endpoint pour le push de métriques en temps réel."""

import json
import time
import logging
from flask_sock import Sock
from harmony.proxmox import manager as mgr

log = logging.getLogger('harmony.ws')


def init_ws_metrics(app):
    sock = Sock(app)

    @sock.route('/ws/metrics')
    def ws_metrics(ws):
        """Pousse les métriques agrégées toutes les 5s."""
        log.info('[ws] Client connecté /ws/metrics')
        try:
            while True:
                payload = _collect_metrics()
                ws.send(json.dumps(payload))
                time.sleep(5)
        except Exception:
            pass  # Client déconnecté
        log.info('[ws] Client déconnecté /ws/metrics')


def _collect_metrics() -> dict:
    """Collecte CPU/RAM pour tous les clusters connectés."""
    result = {}
    for cluster_id, client in mgr.all_clients().items():
        try:
            nodes = client.nodes()
            result[cluster_id] = {
                'nodes': [
                    {
                        'id': n.get('id') or n.get('node', ''),
                        'name': n.get('node', n.get('name', '')),
                        'status': n.get('status', 'unknown'),
                        'cpu': n.get('cpu', 0),
                        'maxcpu': n.get('maxcpu', 1),
                        'mem': n.get('mem', 0),
                        'maxmem': n.get('maxmem', 1),
                    }
                    for n in nodes
                ],
                'ts': time.time(),
            }
        except Exception as e:
            result[cluster_id] = {'error': str(e), 'ts': time.time()}
    return {'type': 'metrics', 'data': result}
