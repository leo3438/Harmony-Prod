# -*- coding: utf-8 -*-
"""
Harmony — mesure de la disponibilité des VM (thread de fond).

Chaque minute, note si chaque VM tourne. Quand Harmony ou le cluster ne répond
pas, on ne sait pas : ce temps n'est compté ni comme marche ni comme arrêt.
"""

import logging
import math
import threading
import time
from datetime import datetime, timezone

from harmony import db
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.availability')
INTERVAL = 60
MAX_GAP = 180    # au-delà, la mesure a été interrompue
KEEP_DAYS = 100
_started = False


def _states(resources: list) -> list:
    """[(vmid, nom, en marche)], sans les VM dont l'état est inconnu."""
    offline = {r.get('node') for r in resources if r.get('type') == 'node' and r.get('status') == 'offline'}
    found = []
    for r in resources:
        if r.get('type') not in ('qemu', 'lxc') or r.get('template'):
            continue
        status = r.get('status')
        if status == 'unknown' and r.get('node') not in offline:
            continue
        found.append((r['vmid'], r.get('name') or '', status == 'running'))
    return found


def measure_once(now: float = None):
    for cluster_id, client in mgr.all_clients().items():
        if not hasattr(client, 'cluster_resources'):
            continue
        try:
            states = _states(client.cluster_resources())
        except Exception as e:
            logger.warning('[availability] cluster %s : %s', cluster_id, e)
            continue
        db.record_availability(cluster_id, states, time.time() if now is None else now, MAX_GAP)


def summary(cluster_id: str, days: int, now: float = None) -> list:
    """Disponibilité de chaque VM sur les derniers jours, d'après ce qui a été mesuré."""
    now = time.time() if now is None else now
    since = now - days * 86400
    by_vm = {}
    for row in db.load_availability(cluster_id, since):
        by_vm.setdefault((row['cluster_id'], row['vmid']), []).append(row)

    result = []
    for (cid, vmid), periods in by_vm.items():
        measured = down = 0.0
        incidents, last_down, was_up = 0, None, False
        for p in periods:
            length = p['ended'] - max(p['started'], since)
            measured += length
            if not p['up']:
                down += length
                if was_up:  # elle tournait, puis s'est arrêtée
                    incidents += 1
                    last_down = datetime.fromtimestamp(p['started'], timezone.utc).isoformat()
            was_up = bool(p['up'])
        if not measured:
            continue
        result.append({
            'cluster_id': cid, 'vmid': vmid, 'vm_name': periods[-1]['vm_name'],
            # Arrondi vers le bas : 99,999 n'est pas 100
            'uptime_pct': math.floor((1 - down / measured) * 10000 + 1e-6) / 100,
            'downtime_min': math.ceil(down / 60),
            'measured_min': int(measured / 60),
            'incidents': incidents,
            'last_down': last_down,
            'always_down': not any(p['up'] for p in periods),
        })
    return result


def _loop():
    last_purge = 0.0
    while True:
        try:
            measure_once()
            if time.monotonic() - last_purge > 3600 or not last_purge:
                db.purge_availability(time.time() - KEEP_DAYS * 86400)
                last_purge = time.monotonic()
        except Exception as e:
            logger.error('[availability] %s', e)
        time.sleep(INTERVAL)


def start():
    global _started
    if _started:
        return
    _started = True
    threading.Thread(target=_loop, daemon=True, name='harmony-availability').start()
