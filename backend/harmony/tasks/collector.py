# -*- coding: utf-8 -*-
"""
Harmony — collecteur de métriques background.
Thread daemon, interroge chaque cluster toutes les 15s.
"""

import time
import logging
import threading
from harmony.proxmox import manager as mgr
from harmony.api.metrics import push

logger = logging.getLogger('harmony.collector')
_INTERVAL = 15


def _collect():
    ts = time.time()
    for cid, client in mgr.all_clients().items():
        try:
            for res in client.cluster_resources() or []:
                t = res.get('type')
                if t == 'node':
                    node = res.get('node', '')
                    maxcpu = res.get('maxcpu', 1) or 1
                    maxmem = res.get('maxmem', 1) or 1
                    push(cid, f'node:{node}:cpu',    ts, round((res.get('cpu', 0) or 0) * 100, 1))
                    push(cid, f'node:{node}:mem',    ts, round((res.get('mem', 0) or 0) / maxmem * 100, 1))
                    push(cid, f'node:{node}:netin',  ts, res.get('netin', 0) or 0)
                    push(cid, f'node:{node}:netout', ts, res.get('netout', 0) or 0)
                elif t in ('qemu', 'lxc'):
                    vmid = res.get('vmid')
                    if vmid is None:
                        continue
                    maxmem = res.get('maxmem', 1) or 1
                    push(cid, f'vm:{vmid}:cpu',      ts, round((res.get('cpu', 0) or 0) * 100, 1))
                    push(cid, f'vm:{vmid}:mem',      ts, round((res.get('mem', 0) or 0) / maxmem * 100, 1))
                    push(cid, f'vm:{vmid}:netin',    ts, res.get('netin', 0) or 0)
                    push(cid, f'vm:{vmid}:netout',   ts, res.get('netout', 0) or 0)
                    push(cid, f'vm:{vmid}:diskread', ts, res.get('diskread', 0) or 0)
                    push(cid, f'vm:{vmid}:diskwrite',ts, res.get('diskwrite', 0) or 0)
        except Exception as e:
            logger.debug(f'[collector] {cid}: {e}')


def _loop():
    logger.info(f'[collector] démarré (intervalle {_INTERVAL}s)')
    while True:
        try:
            _collect()
        except Exception as e:
            logger.warning(f'[collector] erreur: {e}')
        time.sleep(_INTERVAL)


def start():
    t = threading.Thread(target=_loop, daemon=True, name='harmony-collector')
    t.start()
    return t
