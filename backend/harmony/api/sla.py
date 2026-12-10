# -*- coding: utf-8 -*-
from flask import Blueprint, request, jsonify
from harmony import db
from harmony.api.errors import report_errors
from datetime import datetime, timedelta
import json

bp = Blueprint('sla', __name__, url_prefix='/api/sla')
report_errors(bp)

def _compute_sla(events: list, days: int = 30) -> dict:
    cutoff = datetime.utcnow() - timedelta(days=days)
    total_min = days * 24 * 60
    down_min = 0
    last_down = None
    incidents = 0
    prev_event = None
    prev_ts = None
    for e in events:
        ts = datetime.fromisoformat(e['ts'])
        if ts < cutoff:
            continue
        if e['event'] == 'down':
            last_down = e['ts']
            incidents += 1
            prev_event = 'down'
            prev_ts = ts
        elif e['event'] == 'up' and prev_event == 'down' and prev_ts:
            down_min += (ts - prev_ts).total_seconds() / 60
            prev_event = 'up'
    uptime_pct = max(0.0, (1 - down_min / total_min) * 100) if total_min else 100.0
    return {
        'uptime_pct': round(uptime_pct, 2),
        'downtime_min': int(down_min),
        'incidents': incidents,
        'last_down': last_down,
    }


@bp.route('', methods=['GET'])
def get_sla_overview():
    cluster_id = request.args.get('cluster_id')
    days = int(request.args.get('days', 30))
    events = db.list_all_sla_events(cluster_id)
    # Group by vmid
    by_vm: dict = {}
    for e in events:
        key = (e['cluster_id'], e['vmid'])
        by_vm.setdefault(key, {'cluster_id': e['cluster_id'], 'vmid': e['vmid'], 'vm_name': e['vm_name'], 'events': []})
        by_vm[key]['events'].append(e)
    result = []
    for (cid, vmid), data in by_vm.items():
        sla = _compute_sla(data['events'], days)
        result.append({'cluster_id': cid, 'vmid': vmid, 'vm_name': data['vm_name'], **sla})
    return jsonify(result)


@bp.route('/events', methods=['POST'])
def post_sla_event():
    data = request.json or {}
    try:
        event = db.add_sla_event(data['cluster_id'], data['vmid'], data.get('vm_name', ''), data['event'])
        return jsonify(event), 201
    except Exception as e:
        return jsonify({'error': str(e)}), 400
