# -*- coding: utf-8 -*-
"""
Harmony — planificateur d'actions VM.

L'heure d'une tâche est celle du serveur (variable TZ avec Docker).
"""

import logging
import threading
import time
from datetime import datetime, timedelta, timezone

from harmony import db
from harmony.scheduler import tasks

logger = logging.getLogger('harmony.scheduler')
TICK = 20
MAX_LATE = timedelta(minutes=10)  # au-delà (machine en veille…), on ne rattrape pas
_started = False


def _run():
    last = datetime.now(timezone.utc)
    while True:
        time.sleep(TICK)
        now = datetime.now(timezone.utc)
        try:
            check(last, now)
        except Exception as e:
            logger.error(f'[scheduler] erreur: {e}')
        last = now


def _is_due(s: dict, minute: datetime) -> bool:
    local = minute.astimezone()
    sunday_first = (local.weekday() + 1) % 7  # 0 = dimanche, comme dans l'interface
    days = [int(d) for d in str(s['days']).split(',') if d.strip()]
    return (s['hour'], s['minute']) == (local.hour, local.minute) and sunday_first in days


def check(after: datetime, until: datetime):
    """Lance les tâches prévues entre ces deux instants, sans sauter de minute ni lancer deux fois."""
    after = max(after, until - MAX_LATE)
    minute = after.replace(second=0, microsecond=0) + timedelta(minutes=1)
    schedules = [s for s in db.load_schedules() if s.get('enabled')] if minute <= until else []
    while minute <= until:
        for s in schedules:
            try:
                if _is_due(s, minute):
                    tasks.run(s)
            except Exception as e:
                logger.warning(f'[scheduler] {s["name"]} échec: {e}')
        minute += timedelta(minutes=1)


def start():
    global _started
    if _started:
        return
    _started = True
    # Une tâche suivie au moment de l'arrêt : on ne saura pas comment elle a fini
    db.forget_running_schedules()
    threading.Thread(target=_run, daemon=True, name='harmony-scheduler').start()
    logger.info('[scheduler] démarré')
