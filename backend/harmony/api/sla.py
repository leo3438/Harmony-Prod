# -*- coding: utf-8 -*-
from flask import Blueprint, request, jsonify
from harmony import db
from datetime import datetime, timedelta
import json

bp = Blueprint('sla', __name__, url_prefix='/api/sla')

DEMO_SLA = [
    {'cluster_id':'pve-prod','vmid':100,'vm_name':'nginx-prod',   'uptime_pct':99.97,'downtime_min':13, 'incidents':1,'last_down':None},
    {'cluster_id':'pve-prod','vmid':101,'vm_name':'postgres-db',  'uptime_pct':99.85,'downtime_min':63, 'incidents':2,'last_down':'2024-05-10T02:15:00'},
    {'cluster_id':'pve-prod','vmid':102,'vm_name':'k8s-master',   'uptime_pct':100.0,'downtime_min':0,  'incidents':0,'last_down':None},
    {'cluster_id':'pve-prod','vmid':103,'vm_name':'k8s-worker-01','uptime_pct':98.2, 'downtime_min':259,'incidents':3,'last_down':'2024-05-18T14:30:00'},
    {'cluster_id':'pve-prod','vmid':200,'vm_name':'nginx-ct',     'uptime_pct':99.99,'downtime_min':4,  'incidents':1,'last_down':'2024-04-02T08:00:00'},
    {'cluster_id':'pve-prod','vmid':201,'vm_name':'backup-agent', 'uptime_pct':95.1, 'downtime_min':2102,'incidents':7,'last_down':'2024-05-20T00:00:00'},
]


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
    try:
        events = db.list_all_sla_events(cluster_id)
        if not events:
            return jsonify(DEMO_SLA)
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
    except Exception:
        return jsonify(DEMO_SLA)


@bp.route('/events', methods=['POST'])
def post_sla_event():
    data = request.json or {}
    try:
        event = db.add_sla_event(data['cluster_id'], data['vmid'], data.get('vm_name', ''), data['event'])
        return jsonify(event), 201
    except Exception as e:
        return jsonify({'error': str(e)}), 400
