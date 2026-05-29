# -*- coding: utf-8 -*-
"""
ArmonyProx — gestion des jobs de migration inter-hyperviseur.
"""

import uuid
import json
import logging
from datetime import datetime

from armony import db

log = logging.getLogger('armony.migration')


def create_job(source_cluster: str, source_vmid: str, source_node: str, source_type: str,
               target_cluster: str, target_vmid: int, target_node: str, target_storage: str,
               strategy: str, network_mapping: dict = None, options: dict = None) -> dict:
    """Crée un job de migration dans la DB. Retourne le job dict."""
    job_id = str(uuid.uuid4())
    now = datetime.utcnow().isoformat()
    job = {
        'id': job_id,
        'status': 'pending',
        'source_cluster': source_cluster,
        'source_vmid': str(source_vmid),
        'source_node': source_node,
        'source_type': source_type,
        'target_cluster': target_cluster,
        'target_vmid': int(target_vmid),
        'target_node': target_node,
        'target_storage': target_storage,
        'strategy': strategy,
        'network_mapping': json.dumps(network_mapping or {}),
        'options': json.dumps(options or {}),
        'steps': json.dumps([]),
        'error': None,
        'created_at': now,
        'updated_at': now,
    }
    db.save_cross_migration(job)
    log.info(f'[migration] Job créé: {job_id} ({strategy})')
    return job


def get_job(job_id: str) -> dict | None:
    """Retourne un job par son ID, ou None."""
    return db.get_cross_migration(job_id)


def list_jobs(limit: int = 50) -> list[dict]:
    """Liste les jobs de migration."""
    return db.list_cross_migrations(limit=limit)


def update_job(job_id: str, status: str = None, error: str = None):
    """Met à jour le statut et/ou l'erreur d'un job."""
    kwargs = {}
    if status is not None:
        kwargs['status'] = status
    if error is not None:
        kwargs['error'] = error
    if kwargs:
        db.update_cross_migration(job_id, **kwargs)


def add_step(job_id: str, name: str, status: str = 'pending', message: str = ''):
    """Ajoute une étape au job."""
    job = db.get_cross_migration(job_id)
    if not job:
        return
    steps = json.loads(job.get('steps') or '[]')
    now = datetime.utcnow().isoformat()
    # Eviter les doublons
    for s in steps:
        if s['name'] == name:
            s['status'] = status
            s['message'] = message
            s['updated_at'] = now
            db.update_cross_migration(job_id, steps=json.dumps(steps))
            return
    steps.append({
        'name': name,
        'status': status,
        'message': message,
        'created_at': now,
        'updated_at': now,
    })
    db.update_cross_migration(job_id, steps=json.dumps(steps))


def update_step(job_id: str, step_name: str, status: str, message: str = ''):
    """Met à jour une étape existante."""
    job = db.get_cross_migration(job_id)
    if not job:
        return
    steps = json.loads(job.get('steps') or '[]')
    now = datetime.utcnow().isoformat()
    found = False
    for s in steps:
        if s['name'] == step_name:
            s['status'] = status
            s['message'] = message
            s['updated_at'] = now
            found = True
            break
    if not found:
        steps.append({
            'name': step_name,
            'status': status,
            'message': message,
            'created_at': now,
            'updated_at': now,
        })
    db.update_cross_migration(job_id, steps=json.dumps(steps))
