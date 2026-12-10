# -*- coding: utf-8 -*-
"""Scheduler de rapports — vérifie toutes les heures si des rapports sont à envoyer."""

import threading
import logging
from datetime import datetime, timezone, timedelta

from harmony import db

logger = logging.getLogger('harmony.reports.scheduler')
_thread: threading.Thread | None = None
_stop = threading.Event()


def _is_due(cfg: dict) -> bool:
    last = cfg.get('last_run')
    freq = cfg.get('frequency', 'monthly')
    if not last:
        return True
    try:
        last_dt = datetime.fromisoformat(last).replace(tzinfo=timezone.utc)
    except Exception:
        return True
    now = datetime.now(timezone.utc)
    delta = {'daily': timedelta(days=1), 'weekly': timedelta(weeks=1), 'monthly': timedelta(days=30)}
    return now - last_dt >= delta.get(freq, timedelta(days=30))


def _run():
    while not _stop.wait(timeout=3600):  # vérification toutes les heures
        try:
            configs = db.list_report_configs()
            for cfg in configs:
                if not cfg.get('enabled'):
                    continue
                if _is_due(cfg):
                    try:
                        from harmony.reports.generator import generate_and_store
                        generate_and_store(cfg['id'])
                        logger.info(f"[reports] Rapport généré pour client {cfg['client_id']}")
                    except Exception as e:
                        logger.warning(f"[reports] Erreur génération {cfg['id']}: {e}")
        except Exception as e:
            logger.warning(f'[reports] Erreur scheduler: {e}')


def start():
    global _thread
    if _thread and _thread.is_alive():
        return
    _stop.clear()
    _thread = threading.Thread(target=_run, daemon=True, name='reports-scheduler')
    _thread.start()
    logger.info('[reports] Scheduler démarré')
