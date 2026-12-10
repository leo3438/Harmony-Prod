# -*- coding: utf-8 -*-
"""Exécution d'une tâche planifiée, à l'heure prévue ou à la demande."""

import logging
from datetime import datetime, timezone

from harmony import db, freeze
from harmony.events import emitter
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.scheduler')


def _launch(s: dict):
    if s['action'] != 'backup':  # une sauvegarde ne change pas la VM
        freeze.check()
    client = mgr.require(s['cluster_id'])
    if s['action'] == 'backup':
        if not s.get('storage'):
            raise ValueError('Aucun stockage choisi pour la sauvegarde : recréer la tâche')
        return client.create_backup(s['node'], s['vmid'], s['storage'])
    if s['action'] == 'snapshot':
        # Horodaté : Proxmox refuse deux snapshots du même nom
        name = f'{s.get("snap_name") or "auto"}-{datetime.now():%Y%m%d-%H%M%S}'
        return client.vm_snapshot_create(s['node'], s['vm_type'], s['vmid'], snapname=name,
                                         description='Snapshot planifié Harmony')
    return client.vm_action(s['node'], s['vm_type'], s['vmid'], s['action'])


def run(s: dict):
    """Lance la tâche et garde son résultat. Renvoie l'identifiant de tâche Proxmox."""
    error = None
    try:
        upid = _launch(s)
    except Exception as e:
        error = str(e) or type(e).__name__
        logger.warning(f'[scheduler] {s["name"]} : {error}')
        raise
    finally:
        db.update_schedule_last_run(s['id'], datetime.now(timezone.utc).isoformat(), error)
    logger.info(f'[scheduler] {s["name"]} : {s["action"]} #{s["vmid"]} lancé')
    emitter.emit_vm(s['action'], s['cluster_id'], s['node'], s['vm_type'], s['vmid'])
    return upid
