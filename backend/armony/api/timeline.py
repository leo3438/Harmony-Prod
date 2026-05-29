# -*- coding: utf-8 -*-
"""
ArmonyProx — Timeline des événements.

GET /api/timeline?limit=100&cluster_id=&since=
    → Agrège les événements depuis plusieurs sources et les retourne triés par date DESC.
"""

import logging
import uuid
from datetime import datetime, timedelta, timezone
from flask import Blueprint, jsonify, request
from armony import db

logger = logging.getLogger('armony.api.timeline')
bp = Blueprint('timeline', __name__, url_prefix='/api/timeline')

EVENT_TYPES = {
    'vm_action':   {'icon': 'play',           'color': '#10b981'},
    'alert':       {'icon': 'alert-triangle',  'color': '#f59e0b'},
    'maintenance': {'icon': 'wrench',          'color': '#6366f1'},
    'postinstall': {'icon': 'terminal',        'color': '#8b5cf6'},
    'migration':   {'icon': 'arrow-right',     'color': '#3b82f6'},
    'backup':      {'icon': 'hard-drive',      'color': '#06b6d4'},
    'snapshot':    {'icon': 'camera',          'color': '#ec4899'},
}


def _now():
    return datetime.now(timezone.utc)


def _ts(dt: datetime) -> str:
    return dt.isoformat()


def _demo_events(limit: int = 50) -> list:
    """Génère des événements de démonstration sur les 7 derniers jours."""
    now = _now()
    events = []

    samples = [
        (0.1,  'vm_action',   'VM nginx-prod démarrée',        'start',        'demo-cluster', 'pve01', 100, 'success'),
        (0.3,  'alert',       'CPU pve02 > 90%',               'threshold',    'demo-cluster', 'pve02', None, 'warning'),
        (0.8,  'backup',      'Backup postgres-db réussi',      'vzdump',       'demo-cluster', 'pve01', 101, 'success'),
        (1.2,  'vm_action',   'VM k8s-worker-01 redémarrée',   'reboot',       'demo-cluster', 'pve02', 103, 'success'),
        (1.5,  'snapshot',    'Snapshot nginx-prod créé',       'snapshot',     'demo-cluster', 'pve01', 100, 'success'),
        (1.8,  'migration',   'Migration k8s-master pve01→pve03', 'migrate',   'demo-cluster', 'pve01', 102, 'success'),
        (2.0,  'maintenance', 'Maintenance pve03 démarrée',     'start',        'demo-cluster', 'pve03', None, 'info'),
        (2.4,  'alert',       'Disque /var presque plein',      'threshold',    'demo-cluster', 'pve01', None, 'error'),
        (2.6,  'postinstall', 'Script Docker installé sur CT200', 'run',        'demo-cluster', 'pve01', 200, 'success'),
        (3.1,  'backup',      'Backup k8s-master réussi',       'vzdump',       'demo-cluster', 'pve03', 102, 'success'),
        (3.5,  'vm_action',   'VM backup-agent arrêtée',        'stop',         'demo-cluster', 'pve03', 201, 'info'),
        (4.0,  'snapshot',    'Snapshot postgres-db créé',      'snapshot',     'demo-cluster', 'pve01', 101, 'success'),
        (4.3,  'alert',       'RAM k8s-worker > 90%',           'threshold',    'demo-cluster', 'pve02', 103, 'warning'),
        (4.8,  'migration',   'Migration nginx-ct pve02→pve01', 'migrate',      'demo-cluster', 'pve02', 200, 'success'),
        (5.0,  'maintenance', 'Maintenance pve03 terminée',     'end',          'demo-cluster', 'pve03', None, 'success'),
        (5.2,  'postinstall', 'Script Nginx configuré',         'run',          'demo-cluster', 'pve01', 100, 'success'),
        (5.6,  'backup',      'Backup nginx-ct réussi',         'vzdump',       'demo-cluster', 'pve01', 200, 'success'),
        (5.9,  'vm_action',   'VM postgres-db démarrée',        'start',        'demo-cluster', 'pve01', 101, 'success'),
        (6.2,  'alert',       'Latence réseau élevée sur vmbr0','threshold',    'demo-cluster', 'pve02', None, 'warning'),
        (6.8,  'snapshot',    'Snapshot k8s-master créé',       'snapshot',     'demo-cluster', 'pve03', 102, 'success'),
    ]

    for (days_ago, etype, title, desc, cid, node, vmid, severity) in samples[:limit]:
        events.append({
            'id': str(uuid.uuid4()),
            'type': etype,
            'title': title,
            'description': desc,
            'cluster_id': cid,
            'node': node,
            'vmid': vmid,
            'severity': severity,
            'ts': _ts(now - timedelta(days=days_ago)),
        })

    events.sort(key=lambda e: e['ts'], reverse=True)
    return events


@bp.route('/', methods=['GET'])
def get_timeline():
    """
    Agrège les événements depuis plusieurs sources.
    Query params: limit, cluster_id, since (ISO date)
    """
    try:
        limit = int(request.args.get('limit', 100))
    except (ValueError, TypeError):
        limit = 100

    cluster_id = request.args.get('cluster_id', '').strip() or None
    since_str = request.args.get('since', '').strip() or None

    since_dt = None
    if since_str:
        try:
            since_dt = datetime.fromisoformat(since_str.replace('Z', '+00:00'))
        except ValueError:
            pass

    events = []

    # 1. Audit log (actions VM)
    try:
        audit_entries = db.load_audit_log(limit=200) or []
        for entry in audit_entries:
            ts_raw = entry.get('ts') or entry.get('created_at') or entry.get('timestamp')
            if not ts_raw:
                continue
            method = entry.get('method', '')
            path = entry.get('path', '')
            title = f"{method} {path}"
            etype = 'vm_action'
            severity = 'info'
            if method in ('POST', 'PUT'):
                severity = 'success'
            elif method == 'DELETE':
                severity = 'warning'
            events.append({
                'id': f"audit-{entry.get('id', uuid.uuid4())}",
                'type': etype,
                'title': title,
                'description': entry.get('body_summary', ''),
                'cluster_id': cluster_id,
                'node': None,
                'vmid': None,
                'severity': severity,
                'ts': str(ts_raw),
            })
    except Exception as exc:
        logger.debug(f'[timeline] audit log: {exc}')

    # Fallback si pas d'événements réels
    if not events:
        demo = _demo_events(limit)
        if cluster_id:
            demo = [e for e in demo if e['cluster_id'] == cluster_id]
        return jsonify(demo[:limit])

    # Filtrer par since_dt
    if since_dt:
        filtered = []
        for e in events:
            try:
                ets = datetime.fromisoformat(e['ts'].replace('Z', '+00:00'))
                if ets >= since_dt:
                    filtered.append(e)
            except Exception:
                filtered.append(e)
        events = filtered

    if cluster_id:
        events = [e for e in events if not e.get('cluster_id') or e['cluster_id'] == cluster_id]

    events.sort(key=lambda e: e.get('ts', ''), reverse=True)
    return jsonify(events[:limit])
