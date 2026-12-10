# -*- coding: utf-8 -*-
"""
Harmony — Timeline des événements.

GET /api/timeline?limit=100&cluster_id=&since=
    → Agrège les événements depuis plusieurs sources et les retourne triés par date DESC.
"""

import logging
import uuid
from datetime import datetime
from flask import Blueprint, jsonify, request
from harmony import db
from harmony.api.errors import report_errors

logger = logging.getLogger('harmony.api.timeline')
bp = Blueprint('timeline', __name__, url_prefix='/api/timeline')
report_errors(bp)

EVENT_TYPES = {
    'vm_action':   {'icon': 'play',           'color': '#10b981'},
    'alert':       {'icon': 'alert-triangle',  'color': '#f59e0b'},
    'maintenance': {'icon': 'wrench',          'color': '#6366f1'},
    'postinstall': {'icon': 'terminal',        'color': '#8b5cf6'},
    'migration':   {'icon': 'arrow-right',     'color': '#3b82f6'},
    'backup':      {'icon': 'hard-drive',      'color': '#06b6d4'},
    'snapshot':    {'icon': 'camera',          'color': '#ec4899'},
}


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
    audit_entries = db.load_audit_log(limit=200) or []
    for entry in audit_entries:
        ts_raw = entry.get('ts') or entry.get('created_at') or entry.get('timestamp')
        if not ts_raw:
            continue
        method = entry.get('method', '')
        path = entry.get('path', '')
        if method in ('SSH', 'VNC'):  # réservé au journal d'audit
            continue
        title = f"{method} {path}"
        etype = 'vm_action'
        severity = 'info'
        if (entry.get('status') or 0) >= 400:
            severity = 'error'
        elif method in ('POST', 'PUT'):
            severity = 'success'
        elif method == 'DELETE':
            severity = 'warning'
        events.append({
            'id': f"audit-{entry.get('id', uuid.uuid4())}",
            'type': etype,
            'title': title,
            'description': entry.get('body_summary', ''),
            # Le journal ne dit pas quel cluster est concerné
            'cluster_id': None,
            'node': None,
            'vmid': None,
            'severity': severity,
            'ts': str(ts_raw),
        })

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
