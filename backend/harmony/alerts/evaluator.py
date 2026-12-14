# -*- coding: utf-8 -*-
"""
Harmony — évaluateur d'alertes (thread de fond).

Vérifie toutes les INTERVAL secondes les métriques des noeuds
pour chaque règle active, déclenche ou résout les alertes.
"""

import uuid
import logging
import threading
import time
from datetime import datetime, timezone

from harmony import db
from harmony.events import emitter
from harmony.proxmox import manager as mgr
from harmony.alerts.notifier import send_webhook

logger = logging.getLogger('harmony.alerts.evaluator')
INTERVAL = 60   # secondes entre deux évaluations


def _utcnow() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S')


def _get_metric_value(client, node_data: dict, metric: str, node: str) -> float | None:
    """Renvoie la valeur du metric (0-100) pour le noeud, ou None si indisponible."""
    if metric == 'cpu':
        cpu = node_data.get('cpu', 0)
        return float(cpu) * 100.0

    if metric == 'mem':
        mem   = node_data.get('mem', 0)
        maxmem = node_data.get('maxmem', 0)
        return (mem / maxmem * 100.0) if maxmem else None

    if metric == 'disk':
        disk    = node_data.get('disk', 0)
        maxdisk = node_data.get('maxdisk', 0)
        return (disk / maxdisk * 100.0) if maxdisk else None

    if metric == 'swap':
        try:
            st = client.node_status(node)
            swap = st.get('swap', {})
            total = swap.get('total', 0)
            used  = swap.get('used', 0)
            return (used / total * 100.0) if total else None
        except Exception:
            return None

    return None


def evaluate_once():
    rules = db.load_alert_rules()
    if not rules:
        return

    # Regrouper les règles par cluster
    by_cluster: dict[str, list] = {}
    for r in rules:
        if not r.get('enabled', 1):
            continue
        by_cluster.setdefault(r['cluster_id'], []).append(r)

    for cluster_id, cluster_rules in by_cluster.items():
        client = mgr.get(cluster_id)
        if not client:
            continue
        try:
            resources = client.cluster_resources('node')
        except Exception as e:
            logger.warning(f'[evaluator] cluster {cluster_id}: {e}')
            continue

        node_map = {r['node']: r for r in resources}

        for rule in cluster_rules:
            target_node = rule.get('node')
            nodes_to_check = [target_node] if target_node else list(node_map.keys())

            for node in nodes_to_check:
                nd = node_map.get(node)
                if nd is None:
                    continue

                value = _get_metric_value(client, nd, rule['metric'], node)
                if value is None:
                    continue

                threshold = float(rule['threshold'])
                active_event = db.get_active_event_for_rule_node(rule['id'], node)

                if value >= threshold:
                    if not active_event:
                        # Déclencher l'alerte
                        event = {
                            'id':         str(uuid.uuid4()),
                            'rule_id':    rule['id'],
                            'rule_name':  rule['name'],
                            'cluster_id': cluster_id,
                            'node':       node,
                            'metric':     rule['metric'],
                            'value':      round(value, 2),
                            'threshold':  threshold,
                            'severity':   rule['severity'],
                            'status':     'active',
                            'fired_at':   _utcnow(),
                            'resolved_at': None,
                        }
                        db.save_alert_event(event)
                        emitter.emit('alert.fired', event)
                        logger.info(
                            f'[ALERT FIRED] {rule["name"]} — '
                            f'{rule["metric"]}={value:.1f}% sur {node}'
                        )
                        if rule.get('webhook_url'):
                            send_webhook(rule['webhook_url'], rule.get('webhook_type', 'generic'), event)
                        # Intégration Zammad
                        try:
                            zc = db.get_zammad_client()
                            if not db.get_zammad_config().get('auto_alert'):  # case décochée dans les réglages
                                zc = None
                            if zc:
                                zc.create_ticket(
                                    title=f"[Harmony] Alerte : {rule.get('name', 'Alerte')} — {node}",
                                    body=f"Cluster: {cluster_id}\nNœud: {node}\nValeur: {round(value,2)}\nSeuil: {threshold}\nHorodatage: {datetime.utcnow().isoformat()}",
                                    tags=['harmony', f'node-{node}']
                                )
                        except Exception as e:
                            logger.warning(f'[evaluator] ticket Zammad non créé : {e}')
                    else:
                        # Mettre à jour la valeur courante
                        active_event['value'] = round(value, 2)
                        db.save_alert_event(active_event)
                else:
                    if active_event:
                        # Résoudre l'alerte
                        active_event['status']      = 'resolved'
                        active_event['resolved_at'] = _utcnow()
                        active_event['value']       = round(value, 2)
                        db.save_alert_event(active_event)
                        emitter.emit('alert.resolved', active_event)
                        logger.info(
                            f'[ALERT RESOLVED] {rule["name"]} — '
                            f'{rule["metric"]}={value:.1f}% sur {node}'
                        )
                        if rule.get('webhook_url'):
                            send_webhook(rule['webhook_url'], rule.get('webhook_type', 'generic'), active_event)


def _loop():
    logger.info(f'[evaluator] Démarré (intervalle={INTERVAL}s)')
    while True:
        try:
            evaluate_once()
        except Exception as e:
            logger.exception(f'[evaluator] Erreur inattendue: {e}')
        time.sleep(INTERVAL)


def start():
    t = threading.Thread(target=_loop, name='alert-evaluator', daemon=True)
    t.start()
    return t
