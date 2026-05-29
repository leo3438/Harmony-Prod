# -*- coding: utf-8 -*-
"""
ArmonyProx — API alertes.

GET    /api/alerts/rules                   Liste toutes les règles
POST   /api/alerts/rules                   Créer une règle
PUT    /api/alerts/rules/<id>              Modifier une règle
DELETE /api/alerts/rules/<id>             Supprimer une règle
PATCH  /api/alerts/rules/<id>/toggle      Activer / désactiver

GET    /api/alerts/events?status=active   Liste les alertes déclenchées
GET    /api/alerts/events/count           Nombre d'alertes actives
DELETE /api/alerts/events/<id>            Acquitter / supprimer un événement
"""

import uuid
import logging
from datetime import datetime, timezone
from flask import Blueprint, jsonify, request
from armony import db

logger = logging.getLogger('armony.api.alerts')
bp = Blueprint('alerts', __name__, url_prefix='/api/alerts')

VALID_METRICS   = {'cpu', 'mem', 'disk', 'swap'}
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


@bp.route('/rules', methods=['POST'])
def create_rule():
    body = request.get_json(silent=True) or {}
    errors = _validate_rule_body(body)
    if errors:
        return jsonify({'error': errors}), 400

    rule = {
        'id':           str(uuid.uuid4()),
        'name':         body['name'].strip(),
        'cluster_id':   body['cluster_id'].strip(),
        'node':         body.get('node', '').strip() or None,
        'metric':       body['metric'],
        'threshold':    float(body['threshold']),
        'severity':     body.get('severity', 'warning'),
        'webhook_url':  body.get('webhook_url', '').strip() or None,
        'webhook_type': body.get('webhook_type', 'generic'),
        'enabled':      True,
        'created_at':   _utcnow(),
    }
    db.save_alert_rule(rule)
    logger.info(f'Règle créée: {rule["name"]} ({rule["id"]})')
    return jsonify({'rule': rule}), 201


@bp.route('/rules/<rule_id>', methods=['PUT'])
def update_rule(rule_id):
    body = request.get_json(silent=True) or {}
    errors = _validate_rule_body(body)
    if errors:
        return jsonify({'error': errors}), 400

    rule = {
        'id':           rule_id,
        'name':         body['name'].strip(),
        'cluster_id':   body['cluster_id'].strip(),
        'node':         body.get('node', '').strip() or None,
        'metric':       body['metric'],
        'threshold':    float(body['threshold']),
        'severity':     body.get('severity', 'warning'),
        'webhook_url':  body.get('webhook_url', '').strip() or None,
        'webhook_type': body.get('webhook_type', 'generic'),
        'enabled':      bool(body.get('enabled', True)),
        'created_at':   _utcnow(),
    }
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
    if body.get('metric') not in VALID_METRICS:
        return f'"metric" invalide (valeurs: {", ".join(VALID_METRICS)})'
    try:
        t = float(body.get('threshold', -1))
        if not (0 < t <= 100):
            raise ValueError
    except (ValueError, TypeError):
        return '"threshold" doit être un nombre entre 1 et 100'
    if body.get('severity') and body['severity'] not in VALID_SEVERITY:
        return f'"severity" invalide (valeurs: {", ".join(VALID_SEVERITY)})'
    if body.get('webhook_type') and body['webhook_type'] not in VALID_HOOK_TYPE:
        return f'"webhook_type" invalide (valeurs: {", ".join(VALID_HOOK_TYPE)})'
    return ''
