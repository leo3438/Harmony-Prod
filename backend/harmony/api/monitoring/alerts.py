"""API alertes."""

import uuid
import logging
from datetime import datetime, timezone
from flask import Blueprint, jsonify, request
from harmony import db

logger = logging.getLogger('harmony.api.monitoring.alerts')
bp = Blueprint('alerts', __name__, url_prefix='/api/alerts')

VALID_METRICS   = {'cpu', 'mem', 'disk', 'swap'}
VM_METRICS      = {'cpu', 'mem'}   # Proxmox ne donne pas l'occupation disque d'une machine sans agent
VALID_TARGETS   = {'node', 'vm'}
VALID_SEVERITY  = {'warning', 'critical'}
VALID_HOOK_TYPE = {'generic', 'slack', 'discord'}


def _utcnow():
    return datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S')


# ── Règles ────────────────────────────────────────────────────────────────────

@bp.route('/rules', methods=['GET'])
def list_rules():
    cluster_id = request.args.get('cluster_id')
    rules = db.load_alert_rules(cluster_id)
    return jsonify({'rules': rules})


MAX_DURATION = 24 * 60  # minutes


def _rule_from_body(body: dict, rule_id: str, created_at: str) -> dict:
    return {
        'id':               rule_id,
        'name':             body['name'].strip(),
        'cluster_id':       body['cluster_id'].strip(),
        'target':           body.get('target') or 'node',
        'node':             (body.get('node') or '').strip() or None,
        'vmid':             (str(body.get('vmid') or '').strip() or None) if body.get('target') == 'vm' else None,
        'metric':           body['metric'],
        'threshold':        float(body['threshold']),
        'severity':         body.get('severity') or 'warning',
        'webhook_url':      (body.get('webhook_url') or '').strip() or None,
        'webhook_type':     body.get('webhook_type') or 'generic',
        'enabled':          bool(body.get('enabled', True)),
        'created_at':       created_at,
        'duration_minutes': int(body.get('duration_minutes') or 0),
        'channel_ids':      list(dict.fromkeys(body.get('channel_ids') or [])),
    }


@bp.route('/rules', methods=['POST'])
def create_rule():
    body = request.get_json(silent=True) or {}
    errors = _validate_rule_body(body)
    if errors:
        return jsonify({'error': errors}), 400
    rule = _rule_from_body(body, str(uuid.uuid4()), _utcnow())
    db.save_alert_rule(rule)
    logger.info(f'Règle créée: {rule["name"]} ({rule["id"]})')
    return jsonify({'rule': rule}), 201


@bp.route('/rules/<rule_id>', methods=['PUT'])
def update_rule(rule_id):
    body = request.get_json(silent=True) or {}
    errors = _validate_rule_body(body)
    if errors:
        return jsonify({'error': errors}), 400
    old = next((r for r in db.load_alert_rules() if r['id'] == rule_id), None)
    if not old:
        return jsonify({'error': 'Règle introuvable'}), 404
    rule = _rule_from_body(body, rule_id, old['created_at'])
    db.save_alert_rule(rule)
    return jsonify({'rule': rule})


@bp.route('/rules/<rule_id>', methods=['DELETE'])
def delete_rule(rule_id):
    db.delete_alert_rule(rule_id)
    return jsonify({'status': 'ok'})


@bp.route('/rules/<rule_id>/toggle', methods=['PATCH'])
def toggle_rule(rule_id):
    rules = db.load_alert_rules()
    rule  = next((r for r in rules if r['id'] == rule_id), None)
    if not rule:
        return jsonify({'error': 'Règle introuvable'}), 404
    rule['enabled'] = 0 if rule.get('enabled', 1) else 1
    db.save_alert_rule(rule)
    return jsonify({'rule': rule})


# ── Événements ────────────────────────────────────────────────────────────────

@bp.route('/events', methods=['GET'])
def list_events():
    status = request.args.get('status')   # 'active' | 'resolved' | None
    limit  = int(request.args.get('limit', 100))
    events = db.load_alert_events(status=status, limit=limit)
    return jsonify({'events': events})


@bp.route('/events/count', methods=['GET'])
def count_active():
    events = db.load_alert_events(status='active')
    return jsonify({'count': len(events)})


@bp.route('/events/<event_id>', methods=['DELETE'])
def delete_event(event_id):
    # Acquittement : on résout manuellement l'événement
    events = db.load_alert_events()
    ev = next((e for e in events if e['id'] == event_id), None)
    if not ev:
        return jsonify({'error': 'Événement introuvable'}), 404
    ev['status']      = 'resolved'
    ev['resolved_at'] = _utcnow()
    db.save_alert_event(ev)
    return jsonify({'status': 'ok'})


# ── Validation ────────────────────────────────────────────────────────────────

def _validate_rule_body(body: dict) -> str:
    if not body.get('name', '').strip():
        return '"name" requis'
    if not body.get('cluster_id', '').strip():
        return '"cluster_id" requis'
    target = body.get('target') or 'node'
    if target not in VALID_TARGETS:
        return '"target" invalide (valeurs: node, vm)'
    if body.get('metric') not in VALID_METRICS:
        return f'"metric" invalide (valeurs: {", ".join(VALID_METRICS)})'
    if target == 'vm' and body['metric'] not in VM_METRICS:
        return 'Une règle de machine surveille le processeur ou la mémoire'
    vmid = str(body.get('vmid') or '').strip()
    if target == 'vm' and vmid and not vmid.isdigit():
        return '"vmid" doit être un numéro de machine'
    try:
        t = float(body.get('threshold', -1))
        if not (0 < t <= 100):
            raise ValueError
    except (ValueError, TypeError):
        return '"threshold" doit être un nombre entre 1 et 100'
    duration = body.get('duration_minutes', 0)
    if isinstance(duration, bool) or not isinstance(duration, int) or not 0 <= duration <= MAX_DURATION:
        return f'"duration_minutes" doit être un nombre entier de minutes, entre 0 et {MAX_DURATION}'
    channels = body.get('channel_ids', [])
    if not isinstance(channels, list) or not all(isinstance(c, str) for c in channels):
        return '"channel_ids" doit être une liste'
    known = {c['id'] for c in db.load_notification_channels()}
    if unknown := [c for c in channels if c not in known]:
        return f'Canal de notification inconnu : {", ".join(unknown)}'
    if body.get('severity') and body['severity'] not in VALID_SEVERITY:
        return f'"severity" invalide (valeurs: {", ".join(VALID_SEVERITY)})'
    if body.get('webhook_type') and body['webhook_type'] not in VALID_HOOK_TYPE:
        return f'"webhook_type" invalide (valeurs: {", ".join(VALID_HOOK_TYPE)})'
    return ''
