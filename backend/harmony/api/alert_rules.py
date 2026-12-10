# -*- coding: utf-8 -*-
import uuid, datetime, json
from flask import Blueprint, request, jsonify
from harmony import db
from harmony.proxmox import manager as mgr

bp = Blueprint('alert_rules', __name__, url_prefix='/api/alert-rules')

DEMO_RULES = [
    {
        'id': 'rule-demo-1', 'name': 'CPU VM élevé',
        'metric': 'cpu', 'operator': 'gt', 'threshold': 85.0,
        'scope': 'vm', 'target': '', 'cluster_id': '',
        'enabled': 1, 'created_at': '2026-01-01T00:00:00'
    },
    {
        'id': 'rule-demo-2', 'name': 'Mémoire nœud saturée',
        'metric': 'memory', 'operator': 'gt', 'threshold': 90.0,
        'scope': 'node', 'target': '', 'cluster_id': '',
        'enabled': 1, 'created_at': '2026-02-01T00:00:00'
    },
    {
        'id': 'rule-demo-3', 'name': 'Disque presque plein',
        'metric': 'disk', 'operator': 'gt', 'threshold': 80.0,
        'scope': 'cluster', 'target': '', 'cluster_id': '',
        'enabled': 1, 'created_at': '2026-03-01T00:00:00'
    },
]


@bp.route('', methods=['GET'])
def list_rules():
    rules = db.list_alert_rules_cfg()
    return jsonify(rules if rules else DEMO_RULES)


@bp.route('/<rule_id>', methods=['GET'])
def get_rule(rule_id: str):
    r = db.get_alert_rule_cfg(rule_id)
    if not r:
        demo = next((d for d in DEMO_RULES if d['id'] == rule_id), None)
        if demo:
            return jsonify(demo)
        return jsonify({'error': 'not found'}), 404
    return jsonify(r)


@bp.route('', methods=['POST'])
def create_rule():
    data = request.json or {}
    if not data.get('name'):
        return jsonify({'error': 'name required'}), 400
    data['id'] = uuid.uuid4().hex[:8]
    data['created_at'] = datetime.datetime.utcnow().isoformat()
    data.setdefault('enabled', 1)
    try:
        r = db.save_alert_rule_cfg(data)
        return jsonify(r), 201
    except Exception:
        return jsonify(data), 201


@bp.route('/<rule_id>', methods=['PUT'])
def update_rule(rule_id: str):
    data = request.json or {}
    data['id'] = rule_id
    try:
        r = db.save_alert_rule_cfg(data)
        return jsonify(r)
    except Exception:
        data.setdefault('created_at', datetime.datetime.utcnow().isoformat())
        return jsonify(data)


@bp.route('/<rule_id>', methods=['DELETE'])
def delete_rule(rule_id: str):
    try:
        db.delete_alert_rule_cfg(rule_id)
    except Exception:
        pass
    return jsonify({'ok': True})


def _metric_pct(vm: dict, metric: str):
    """Renvoie la valeur du metric (0-100) pour une ressource, ou None."""
    if metric == 'cpu':
        return round(float(vm.get('cpu', 0) or 0) * 100.0, 1)
    if metric == 'memory':
        maxmem = float(vm.get('maxmem', 0) or 0)
        return round(float(vm.get('mem', 0) or 0) / maxmem * 100.0, 1) if maxmem else None
    if metric == 'disk':
        maxdisk = float(vm.get('maxdisk', 0) or 0)
        return round(float(vm.get('disk', 0) or 0) / maxdisk * 100.0, 1) if maxdisk else None
    return None


def _triggered(value: float, operator: str, threshold: float) -> bool:
    if value is None:
        return False
    if operator == 'gt':
        return value > threshold
    if operator == 'lt':
        return value < threshold
    return False


@bp.route('/evaluate', methods=['POST'])
def evaluate():
    cluster_id = request.args.get('cluster_id', '')
    client = mgr.get(cluster_id)
    if not client:
        return jsonify({'error': f'Cluster {cluster_id} non connecté', 'triggered': []}), 404

    try:
        resources = client.cluster_resources()
    except Exception as e:
        return jsonify({'error': str(e), 'triggered': []}), 500

    vms = [r for r in resources if r.get('type') in ('qemu', 'lxc')]

    rules = db.list_alert_rules_cfg()
    triggered = []
    for rule in rules:
        if not rule.get('enabled', 1):
            continue
        # Filtrer par cluster_id si la règle en cible un précis
        if rule.get('cluster_id') and rule['cluster_id'] != cluster_id:
            continue
        scope = rule.get('scope', 'vm')
        target = (rule.get('target') or '').strip()

        for vm in vms:
            # Scope : vm → match sur vmid ; node → match sur node ; cluster → tout
            if scope == 'vm' and target and str(vm.get('vmid', '')) != target:
                continue
            if scope == 'node' and target and vm.get('node', '') != target:
                continue

            value = _metric_pct(vm, rule.get('metric', 'cpu'))
            if value is None:
                continue
            if _triggered(value, rule.get('operator', 'gt'), float(rule.get('threshold', 0))):
                triggered.append({
                    'rule': rule,
                    'current_value': value,
                    'vm_name': vm.get('name', f"vm-{vm.get('vmid', '?')}"),
                })

    return jsonify({'triggered': triggered, 'evaluated': len(rules), 'vms_checked': len(vms)})
