# -*- coding: utf-8 -*-
"""
ArmonyProx — Backup Calendar API.

GET /api/backup-calendar?cluster_id=&month=2026-05
    → Retourne {scheduled: [...], executed: [...]}
"""

import logging
import uuid
import random
from datetime import datetime, timedelta, timezone, date
from flask import Blueprint, jsonify, request
from armony import db

logger = logging.getLogger('armony.api.backup_calendar')
bp = Blueprint('backup_calendar', __name__)


def _demo_calendar(month: str, cluster_id: str) -> dict:
    """
    Génère des données de démonstration de backup sur les 30 derniers jours
    et les 30 prochains jours.
    """
    try:
        year, mon = map(int, month.split('-'))
    except Exception:
        now = datetime.now(timezone.utc)
        year, mon = now.year, now.month

    today = date.today()
    scheduled = []
    executed = []

    vm_names = ['nginx-prod', 'postgres-db', 'k8s-master', 'k8s-worker-01', 'nginx-ct']
    policies = ['daily-full', 'weekly-incremental', 'nightly-snapshot']

    # Générer 30 derniers jours d'exécutions
    for day_offset in range(1, 31):
        d = today - timedelta(days=day_offset)
        if d.month != mon or d.year != year:
            continue
        d_str = d.isoformat()
        # 1 à 3 backups par jour
        num = random.randint(1, 3)
        for _ in range(num):
            vm = random.choice(vm_names)
            status = 'success' if random.random() > 0.1 else 'error'
            size = random.randint(1, 50) * 1024 * 1024 * 1024  # 1-50 GB
            executed.append({
                'date': d_str,
                'cluster_id': cluster_id or 'demo-cluster',
                'vm_name': vm,
                'policy_name': random.choice(policies),
                'status': status,
                'size_bytes': size if status == 'success' else None,
                'type': 'executed',
            })

    # Générer 30 prochains jours de planifications
    for day_offset in range(0, 31):
        d = today + timedelta(days=day_offset)
        if d.month != mon or d.year != year:
            continue
        d_str = d.isoformat()
        if random.random() > 0.5:
            vm = random.choice(vm_names)
            scheduled.append({
                'date': d_str,
                'cluster_id': cluster_id or 'demo-cluster',
                'vm_name': vm,
                'policy_name': random.choice(policies),
                'status': 'planned',
                'size_bytes': None,
                'type': 'planned',
            })

    return {'scheduled': scheduled, 'executed': executed}


@bp.route('/api/backup-calendar', methods=['GET'])
def backup_calendar():
    """
    Retourne les backups planifiés et exécutés pour le mois donné.
    """
    cluster_id = request.args.get('cluster_id', '').strip() or None
    month = request.args.get('month', '').strip()

    if not month:
        now = datetime.now(timezone.utc)
        month = f'{now.year}-{now.month:02d}'

    try:
        scheduled_list = []
        executed_list = []

        # Tenter de lire les backup policies réelles
        try:
            policies = db.load_backup_policies() or []
            if policies:
                # Calculer les prochaines exécutions pour ce mois
                try:
                    year, mon = map(int, month.split('-'))
                except Exception:
                    year, mon = datetime.now().year, datetime.now().month

                for policy in policies:
                    if cluster_id and policy.get('cluster_id') != cluster_id:
                        continue
                    vm_name = policy.get('vm_name', policy.get('name', 'VM inconnue'))
                    # Simplification : ajouter une entrée planifiée par semaine dans le mois
                    import calendar as cal_module
                    _, days_in_month = cal_module.monthrange(year, mon)
                    for day in range(1, days_in_month + 1, 7):
                        d_str = f'{year}-{mon:02d}-{day:02d}'
                        scheduled_list.append({
                            'date': d_str,
                            'cluster_id': policy.get('cluster_id', cluster_id or ''),
                            'vm_name': vm_name,
                            'policy_name': policy.get('name', 'backup'),
                            'status': 'planned',
                            'size_bytes': None,
                            'type': 'planned',
                        })
        except Exception as exc:
            logger.debug(f'[backup_calendar] policies: {exc}')

        # Tenter de lire l'historique depuis l'audit log
        try:
            audit_entries = db.load_audit_log(limit=500) or []
            for entry in audit_entries:
                path = entry.get('path', '')
                if 'backup' not in path.lower() and 'vzdump' not in path.lower():
                    continue
                ts_raw = entry.get('ts') or entry.get('created_at')
                if not ts_raw:
                    continue
                try:
                    dt = datetime.fromisoformat(str(ts_raw).replace('Z', '+00:00'))
                    entry_month = f'{dt.year}-{dt.month:02d}'
                    if entry_month != month:
                        continue
                    executed_list.append({
                        'date': dt.date().isoformat(),
                        'cluster_id': cluster_id or '',
                        'vm_name': entry.get('vm_name', 'VM'),
                        'status': 'success',
                        'size_bytes': None,
                        'type': 'executed',
                    })
                except Exception:
                    pass
        except Exception as exc:
            logger.debug(f'[backup_calendar] audit: {exc}')

        # Fallback démo si pas de données réelles
        if not scheduled_list and not executed_list:
            return jsonify(_demo_calendar(month, cluster_id or 'demo-cluster'))

        return jsonify({'scheduled': scheduled_list, 'executed': executed_list})

    except Exception as exc:
        logger.warning(f'[backup_calendar] Fallback démo: {exc}')
        return jsonify(_demo_calendar(month, cluster_id or 'demo-cluster'))
