# -*- coding: utf-8 -*-
"""
Harmony — exécuteur de migrations inter-hyperviseur.

Thread daemon qui scrute la DB toutes les 5 secondes et exécute
les jobs en statut 'pending'.
"""

import threading
import time
import logging

from harmony import db

log = logging.getLogger('harmony.migration')
_running = False


def start():
    """Démarre le thread exécuteur (idempotent)."""
    global _running
    if _running:
        return
    _running = True
    t = threading.Thread(target=_loop, daemon=True, name='migration-executor')
    t.start()
    log.info('[migration] Exécuteur démarré')


def _loop():
    while True:
        try:
            jobs = db.list_cross_migrations(limit=100)
            for job in jobs:
                if job['status'] == 'pending':
                    _execute_job(job)
        except Exception as e:
            log.error(f'[migration] Erreur dans la boucle exécuteur: {e}')
        time.sleep(5)


def _execute_job(job: dict):
    """Exécute un job de migration selon sa stratégie."""
    from harmony.events import emitter
    from harmony.migration import strategies
    strategy_name = job['strategy']
    job_id = job['id']
    log.info(f'[migration] Démarrage job {job_id} ({strategy_name})')
    event = {'cluster_id': job.get('source_cluster'), 'node': job.get('source_node'),
             'vmid': job.get('source_vmid'), 'target_cluster': job.get('target_cluster')}
    try:
        db.update_cross_migration(job_id, status='running')
        fn = strategies.get_strategy(strategy_name)
        fn(job)
        db.update_cross_migration(job_id, status='done')
        emitter.emit('migration.done', event)
        log.info(f'[migration] Job {job_id} terminé avec succès')
    except Exception as e:
        log.error(f'[migration] Job {job_id} échoué: {e}')
        db.update_cross_migration(job_id, status='error', error=str(e))
        emitter.emit('migration.error', {**event, 'error': str(e)})
