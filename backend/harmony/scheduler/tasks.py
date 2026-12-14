# -*- coding: utf-8 -*-
"""
Exécution d'une tâche planifiée, à l'heure prévue ou à la demande.

La tâche est lancée sur Proxmox, puis suivie jusqu'à sa fin, en arrière-plan :
son résultat (last_status, last_error) est celui de Proxmox. Après un snapshot,
les plus anciens de la même tâche sont supprimés (keep_last).
"""

import logging
import re
import threading
import time
from datetime import datetime, timezone

from harmony import db, freeze
from harmony.events import emitter
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.scheduler')
POLL = 5
TASK_MAX = 6 * 3600  # une grosse sauvegarde peut être longue


def _launch(s: dict):
    """(client, identifiant de la tâche Proxmox)"""
    if s['action'] != 'backup':  # une sauvegarde ne change pas la VM
        freeze.check()
    client = mgr.require(s['cluster_id'])
    if s['action'] == 'backup':
        if not s.get('storage'):
            raise ValueError('Aucun stockage choisi pour la sauvegarde : recréer la tâche')
        return client, client.create_backup(s['node'], s['vmid'], s['storage'])
    if s['action'] == 'snapshot':
        # Horodaté : Proxmox refuse deux snapshots du même nom
        name = f'{prefix(s)}-{datetime.now():%Y%m%d-%H%M%S}'
        return client, client.vm_snapshot_create(s['node'], s['vm_type'], s['vmid'], snapname=name,
                                                 description='Snapshot planifié Harmony')
    return client, client.vm_action(s['node'], s['vm_type'], s['vmid'], s['action'])


def prefix(s: dict) -> str:
    return s.get('snap_name') or 'auto'


def _background(target, *args):
    threading.Thread(target=target, args=args, daemon=True, name='harmony-task').start()


def run(s: dict):
    """Lance la tâche, puis la suit en arrière-plan. Renvoie l'identifiant de tâche Proxmox."""
    now = datetime.now(timezone.utc).isoformat()
    try:
        client, upid = _launch(s)
    except Exception as e:
        error = str(e) or type(e).__name__
        logger.warning(f'[scheduler] {s["name"]} : {error}')
        db.update_schedule_last_run(s['id'], now, 'error', error)
        raise
    followed = isinstance(upid, str) and upid.startswith('UPID:') and hasattr(client, 'task_status')
    db.update_schedule_last_run(s['id'], now, 'running' if followed else 'ok', None)
    logger.info(f'[scheduler] {s["name"]} : {s["action"]} #{s["vmid"]} lancé')
    emitter.emit_vm(s['action'], s['cluster_id'], s['node'], s['vm_type'], s['vmid'])
    if followed:
        _background(follow, s, client, upid)
    return upid


def _wait(client, node: str, upid: str) -> str:
    """Attend la fin d'une tâche Proxmox ; RuntimeError si elle a échoué."""
    deadline, failures = time.monotonic() + TASK_MAX, 0
    while True:
        try:
            st = client.task_status(node, upid)
            failures = 0
        except Exception:
            failures += 1
            if failures >= 5:
                raise
            st = {}
        if st.get('status') == 'stopped':
            result = st.get('exitstatus') or 'résultat inconnu'
            if result != 'OK' and not result.startswith('WARNINGS'):
                raise RuntimeError(f'Proxmox : {result}')
            return result
        if time.monotonic() > deadline:
            raise RuntimeError('Tâche Proxmox toujours en cours après 6 h')
        time.sleep(POLL)


def _rotate(client, s: dict) -> int:
    """Supprime les snapshots de cette tâche au-delà des keep_last plus récents. Renvoie leur nombre."""
    pattern = re.compile(rf'{re.escape(prefix(s))}-\d{{8}}-\d{{6}}')
    mine = sorted((x for x in client.vm_snapshots(s['node'], s['vm_type'], s['vmid'])
                   if pattern.fullmatch(x.get('name', ''))),
                  key=lambda x: (x.get('snaptime') or 0, x['name']))
    old = mine[:-s['keep_last']]
    for snap in old:  # un à un : Proxmox verrouille la VM pendant une suppression
        _wait(client, s['node'], client.vm_snapshot_delete(s['node'], s['vm_type'], s['vmid'], snap['name']))
    return len(old)


def follow(s: dict, client, upid: str):
    try:
        _wait(client, s['node'], upid)
    except Exception as e:
        logger.warning(f'[scheduler] {s["name"]} : {e}')
        db.update_schedule_result(s['id'], 'error', str(e) or type(e).__name__)
        return
    if s['action'] == 'snapshot' and s.get('keep_last'):
        try:
            removed = _rotate(client, s)
            if removed:
                logger.info(f'[scheduler] {s["name"]} : {removed} ancien(s) snapshot(s) supprimé(s)')
        except Exception as e:
            db.update_schedule_result(s['id'], 'error', f'Snapshot pris, mais les anciens restent : {e}')
            return
    db.update_schedule_result(s['id'], 'ok', None)
