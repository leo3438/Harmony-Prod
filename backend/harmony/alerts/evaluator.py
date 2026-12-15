"""
Évaluateur d'alertes (thread de fond).

Vérifie toutes les INTERVAL secondes les métriques des nœuds, ou des machines,
pour chaque règle active. Une alerte s'ouvre quand le seuil est dépassé depuis la durée de la
règle, et se ferme quand la valeur repasse sous le seuil. À l'ouverture et à la
fermeture, les canaux de notification de la règle sont prévenus.

Le début d'un dépassement est gardé en mémoire : après un redémarrage, la durée
repart de zéro.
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
from harmony.notification import sender

logger = logging.getLogger('harmony.alerts.evaluator')
INTERVAL = 60   # secondes entre deux évaluations

METRIC_NAMES = {'cpu': 'Le processeur', 'mem': 'La mémoire', 'disk': 'Le disque', 'swap': 'Le swap'}

# (règle, nœud ou « vm:<vmid> ») -> début du dépassement, en secondes de _clock
_exceeded_since: dict[tuple[str, str], float] = {}
_clock = time.monotonic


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


def _vm_metric_value(vm: dict, metric: str) -> float | None:
    """Valeur du metric (0-100) d'une machine : processeur ou mémoire."""
    if metric == 'cpu':
        return float(vm.get('cpu') or 0) * 100.0
    if metric == 'mem':
        maxmem = vm.get('maxmem') or 0
        return (vm.get('mem') or 0) / maxmem * 100.0 if maxmem else None
    return None


def _subjects(client, rule: dict, node_map: dict, vms: list):
    """Ce que surveille la règle : (nœud, vmid, nom de la machine, valeur)."""
    if rule.get('target') == 'vm':
        for vm in vms:
            if rule.get('vmid') and str(vm.get('vmid')) != str(rule['vmid']):
                continue
            if rule.get('node') and vm.get('node') != rule['node']:
                continue
            value = _vm_metric_value(vm, rule['metric'])
            if value is not None:
                yield vm.get('node', ''), str(vm['vmid']), vm.get('name') or f"vm-{vm['vmid']}", value
        return
    target_node = rule.get('node')
    for node in ([target_node] if target_node else list(node_map)):
        nd = node_map.get(node)
        if nd is None:
            continue
        value = _get_metric_value(client, nd, rule['metric'], node)
        if value is not None:
            yield node, None, None, value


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
            node_map = {r['node']: r for r in client.cluster_resources('node')}
            vms = []
            if any(r.get('target') == 'vm' for r in cluster_rules):
                vms = [v for v in client.cluster_resources('vm')
                       if v.get('type') in ('qemu', 'lxc') and not v.get('template')]
        except Exception as e:
            logger.warning(f'[evaluator] cluster {cluster_id}: {e}')
            continue

        for rule in cluster_rules:
            for node, vmid, vm_name, value in _subjects(client, rule, node_map, vms):
                _check(rule, cluster_id, node, vmid, vm_name, value)


def _check(rule: dict, cluster_id: str, node: str, vmid, vm_name, value: float):
    """Ouvre, met à jour ou ferme l'alerte d'une règle pour un nœud ou une machine."""
    threshold = float(rule['threshold'])
    active_event = db.get_active_alert_event(rule['id'], node, vmid)
    where = f'{vm_name} ({vmid})' if vmid else node
    key = (rule['id'], f'vm:{vmid}' if vmid else node)
    if value >= threshold:
        since = _exceeded_since.setdefault(key, _clock())
        long_enough = _clock() - since >= int(rule.get('duration_minutes') or 0) * 60
        if not active_event and long_enough:
            event = {
                'id':         str(uuid.uuid4()),
                'rule_id':    rule['id'],
                'rule_name':  rule['name'],
                'cluster_id': cluster_id,
                'node':       node,
                'vmid':       vmid,
                'vm_name':    vm_name,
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
            logger.info(f'[ALERT FIRED] {rule["name"]}, {rule["metric"]}={value:.1f}% sur {where}')
            if rule.get('webhook_url'):
                send_webhook(rule['webhook_url'], rule.get('webhook_type', 'generic'), event)
            notify(rule, event)
            _open_ticket(rule, event)
        elif active_event:
            # Valeur courante, et nœud où tourne la machine (elle a pu migrer)
            active_event.update(value=round(value, 2), node=node, vm_name=vm_name or active_event.get('vm_name'))
            db.save_alert_event(active_event)
    else:
        _exceeded_since.pop(key, None)
        if active_event:
            active_event['status']      = 'resolved'
            active_event['resolved_at'] = _utcnow()
            active_event['value']       = round(value, 2)
            db.save_alert_event(active_event)
            emitter.emit('alert.resolved', active_event)
            logger.info(f'[ALERT RESOLVED] {rule["name"]}, {rule["metric"]}={value:.1f}% sur {where}')
            if rule.get('webhook_url'):
                send_webhook(rule['webhook_url'], rule.get('webhook_type', 'generic'), active_event)
            notify(rule, active_event)


def _open_ticket(rule: dict, event: dict):
    """Ticket Zammad à l'ouverture de l'alerte, si la case est cochée dans les réglages."""
    try:
        zc = db.get_zammad_client()
        if not db.get_zammad_config().get('auto_alert'):
            zc = None
        if zc:
            where = f"machine {event['vm_name']} ({event['vmid']})" if event.get('vmid') else event['node']
            machine = f"Machine: {event['vm_name']} ({event['vmid']})\n" if event.get('vmid') else ''
            zc.create_ticket(
                title=f"[Harmony] Alerte : {rule.get('name', 'Alerte')}, {where}",
                body=(f"Cluster: {event['cluster_id']}\nNœud: {event['node']}\n{machine}"
                      f"Valeur: {event['value']}\nSeuil: {event['threshold']}\n"
                      f"Horodatage: {datetime.utcnow().isoformat()}"),
                tags=['harmony', f"node-{event['node']}"]
            )
    except Exception as e:
        logger.warning(f'[evaluator] ticket Zammad non créé : {e}')


def _number(value: float) -> str:
    return f'{value:.0f}' if float(value).is_integer() else f'{value:.1f}'.replace('.', ',')


def message(rule: dict, event: dict) -> tuple[str, str]:
    """Sujet et texte d'une notification, à l'ouverture ou à la fermeture de l'alerte."""
    what = METRIC_NAMES.get(event['metric'], event['metric'])
    if event.get('vmid'):
        where = f"de la machine {event.get('vm_name') or event['vmid']} ({event['vmid']}, sur {event['node']})"
        short = event.get('vm_name') or event['vmid']
    else:
        where, short = f"du nœud {event['node']}", event['node']
    try:
        cluster = (db.get_cluster(event['cluster_id']) or {}).get('name') or event['cluster_id']
    except Exception:
        cluster = event['cluster_id']
    value, threshold = _number(event['value']), _number(event['threshold'])
    if event['status'] == 'resolved':
        subject = f"[Harmony] Résolu : {rule['name']} ({short})"
        first = f'{what} {where} (cluster {cluster}) est revenu à {value} %, sous le seuil de {threshold} %.'
    else:
        level = 'critique' if event['severity'] == 'critical' else 'avertissement'
        subject = f"[Harmony] Alerte {level} : {rule['name']} ({short})"
        duration = int(rule.get('duration_minutes') or 0)
        during = f', depuis au moins {duration} min' if duration else ''
        first = f'{what} {where} (cluster {cluster}) est à {value} %, au-dessus du seuil de {threshold} %{during}.'
    when = datetime.now().strftime('%d/%m/%Y %H:%M')
    return subject, f"{first}\n\nRègle : {rule['name']}\nHeure : {when}"


def notify(rule: dict, event: dict):
    """Prévient les canaux de la règle. Un canal en échec n'empêche pas les autres."""
    channel_ids = rule.get('channel_ids') or []
    if not channel_ids:
        return
    subject, body = message(rule, event)
    for channel in db.load_notification_channels():
        if channel['id'] not in channel_ids or not channel.get('enabled', 1):
            continue
        try:
            sender.dispatch(channel, subject, body)
        except Exception as e:
            logger.warning('[evaluator] notification %s non envoyée : %s', channel['type'], e)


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
