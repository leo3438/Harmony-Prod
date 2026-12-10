# -*- coding: utf-8 -*-
"""
Harmony — Scheduler (planificateur d'actions VM).

Thread daemon qui tourne toutes les 60 secondes et exécute les schedules
configurés (start, stop, shutdown, reboot, snapshot).
"""

import time
import threading
import logging
from datetime import datetime, timezone

from harmony.events import emitter
from harmony.proxmox import manager as mgr
from harmony import db

logger = logging.getLogger('harmony.scheduler')
_started = False


def _run():
    while True:
        try:
            _check_schedules()
        except Exception as e:
            logger.error(f'[scheduler] erreur: {e}')
        time.sleep(60)


def _check_schedules():
    now = datetime.now(timezone.utc)
    for s in db.load_schedules():
        if not s.get('enabled'):
            continue
        # Parser les jours (stockés comme "0,1,2,3,4,5,6" ou liste)
        raw_days = s.get('days', '0,1,2,3,4,5,6')
        if isinstance(raw_days, str):
            try:
                days = [int(d.strip()) for d in raw_days.split(',') if d.strip()]
            except Exception:
                days = list(range(7))
        else:
            days = list(raw_days)

        # weekday() -> 0=lundi ... 6=dimanche
        if now.weekday() not in days:
            continue
        if now.hour != s['hour'] or now.minute != s['minute']:
            continue

        # Vérifier last_run (éviter double exécution dans la même heure)
        last = s.get('last_run')
        if last:
            try:
                lr = datetime.fromisoformat(last).replace(tzinfo=timezone.utc)
                if (now - lr).total_seconds() < 3600:
                    continue
            except Exception:
                pass

        # Récupérer le client Proxmox pour ce cluster
        client = mgr.get(s['cluster_id'])
        if not client:
            logger.warning(f'[scheduler] {s["name"]} — cluster {s["cluster_id"]} non connecté')
            continue

        try:
            if s['action'] == 'snapshot':
                snap = s.get('snap_name') or f'sched-{now.strftime("%Y%m%d-%H%M")}'
                client.vm_snapshot_create(
                    s['node'], s['vm_type'], s['vmid'],
                    snapname=snap,
                    description='Snapshot planifié Harmony'
                )
            else:
                client.vm_action(s['node'], s['vm_type'], s['vmid'], s['action'])
            logger.info(f'[scheduler] {s["name"]} — {s["action"]} #{s["vmid"]} OK')
            emitter.emit_vm(s['action'], s['cluster_id'], s['node'], s['vm_type'], s['vmid'])
        except Exception as e:
            logger.warning(f'[scheduler] {s["name"]} échec: {e}')
        finally:
            db.update_schedule_last_run(s['id'], now.isoformat())


def start():
    global _started
    if _started:
        return
    _started = True
    t = threading.Thread(target=_run, daemon=True, name='harmony-scheduler')
    t.start()
    logger.info('[scheduler] démarré')
