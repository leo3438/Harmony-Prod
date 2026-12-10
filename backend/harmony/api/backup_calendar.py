# -*- coding: utf-8 -*-
"""
Harmony — calendrier des backups, d'après Proxmox.

GET /api/backup-calendar?cluster_id=&month=2026-05
    → {scheduled: [...], executed: [...], errors: [...]}
"""

import logging
from datetime import datetime

from flask import Blueprint, jsonify, request

from harmony.api.errors import message, report_errors
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.api.backup_calendar')
bp = Blueprint('backup_calendar', __name__)
report_errors(bp)


def _bounds(month: str):
    """Début du mois et début du suivant, en secondes."""
    start = datetime.strptime(month, '%Y-%m')
    end = start.replace(year=start.year + start.month // 12, month=start.month % 12 + 1)
    return int(start.timestamp()), int(end.timestamp())


def _entry(cluster_id, ts, vm_name, policy, status, kind):
    return {
        'date': datetime.fromtimestamp(ts).date().isoformat(),
        'cluster_id': cluster_id,
        'vm_name': vm_name,
        'policy_name': policy,
        'status': status,
        'size_bytes': None,
        'type': kind,
    }


def _executed(cluster_id, client, start, end, names):
    entries = []
    for node in client.nodes():
        if node.get('status') != 'online':
            continue
        for task in client.get(f"/nodes/{node['node']}/tasks", params={
                'typefilter': 'vzdump', 'since': start, 'until': end - 1, 'limit': 500}) or []:
            status = task.get('status') or ''
            if not status:
                continue  # encore en cours
            vmid = str(task.get('id') or '')
            ok = status == 'OK' or status.startswith('WARNINGS')
            entries.append(_entry(
                cluster_id, task['starttime'],
                names.get(vmid, f'VM {vmid}') if vmid else f"Plusieurs VM ({node['node']})",
                None, 'success' if ok else 'error', 'executed'))
    return entries


def _scheduled(cluster_id, client, start, end, names):
    entries = []
    for job in client.get('/cluster/backup') or []:
        # Proxmox ne donne que le prochain passage
        ts = job.get('next-run')
        if not ts or not start <= ts < end or not int(job.get('enabled', 1)):
            continue
        ids = str(job.get('vmid') or '').split(',')
        target = names.get(ids[0], f'VM {ids[0]}') if len(ids) == 1 and ids[0] else (
            f'{len(ids)} VM' if ids[0] else 'Toutes les VM')
        entries.append(_entry(cluster_id, ts, target,
                              job.get('comment') or job.get('id'), 'planned', 'planned'))
    return entries


@bp.route('/api/backup-calendar', methods=['GET'])
def backup_calendar():
    """Backups faits dans le mois et prochains passages prévus."""
    cluster_id = request.args.get('cluster_id', '').strip()
    month = request.args.get('month', '').strip() or datetime.now().strftime('%Y-%m')
    try:
        start, end = _bounds(month)
    except ValueError:
        return jsonify({'error': 'mois invalide'}), 400

    clients = {cluster_id: mgr.require(cluster_id)} if cluster_id else mgr.all_clients()
    scheduled, executed, errors = [], [], []
    for cid, client in clients.items():
        try:
            names = {str(r.get('vmid')): r.get('name') or f"VM {r.get('vmid')}"
                     for r in client.cluster_resources('vm')}
            done = _executed(cid, client, start, end, names)
            planned = _scheduled(cid, client, start, end, names)
        except Exception as exc:
            logger.warning(f'[backup_calendar] {cid} : {exc}')
            errors.append(f'{cid} : {message(exc)}')
            continue
        executed += done
        scheduled += planned
    if errors and len(errors) == len(clients):
        raise RuntimeError(' ; '.join(errors))
    return jsonify({'scheduled': scheduled, 'executed': executed, 'errors': errors})
