# -*- coding: utf-8 -*-
"""Envoie les événements de Harmony aux webhooks abonnés."""

import json
import logging
import threading
from datetime import datetime, timezone

import requests

log = logging.getLogger('harmony.events')

# « vm.* » : Proxmox a accepté l'action ; « migration.* » : elle est finie.
EVENTS = (
    'vm.start', 'vm.stop', 'vm.reboot', 'vm.shutdown', 'vm.reset', 'vm.suspend', 'vm.resume',
    'vm.snapshot', 'vm.backup', 'vm.clone',
    'alert.fired', 'alert.resolved', 'migration.done', 'migration.error',
)
TYPES = ('generic', 'slack', 'discord')


class WebhookError(Exception):
    """Le service n'a pas accepté l'événement. Le message ne contient pas l'URL : elle est secrète."""


def emit(event: str, data: dict):
    """Prévient les webhooks abonnés, sans jamais gêner l'action en cours."""
    try:
        from harmony import db
        for wh in db.load_event_webhooks():
            if wh['enabled'] and event in json.loads(wh['events'] or '[]'):
                threading.Thread(target=_fire, args=(wh, event, data), daemon=True).start()
    except Exception as e:
        log.warning(f'[events] {event} non envoyé : {e}')


def emit_vm(action: str, cluster_id: str, node: str, vm_type: str, vmid, **extra):
    emit(f'vm.{action}', {'cluster_id': cluster_id, 'node': node, 'vm_type': vm_type, 'vmid': vmid, **extra})


def emit_migration(wait, data: dict):
    """Attend la fin d'une migration dans un thread, puis annonce son résultat."""
    def run():
        try:
            wait()
        except Exception as e:
            emit('migration.error', {**data, 'error': str(e)})
        else:
            emit('migration.done', data)
    threading.Thread(target=run, daemon=True).start()


def _fire(wh: dict, event: str, data: dict):
    try:
        send(wh, event, data)
        log.info(f"[events] Webhook {wh['name']} : {event} envoyé")
    except WebhookError as e:
        log.warning(f"[events] Webhook {wh['name']} : {event} — {e}")


def send(wh: dict, event: str, data: dict):
    """Envoie un événement. Lève WebhookError s'il n'est pas accepté."""
    try:
        resp = requests.post(wh['url'], json=_build_payload(wh['webhook_type'], event, data), timeout=10)
    except requests.RequestException as e:
        raise WebhookError(f'service injoignable ({type(e).__name__})') from None
    if not resp.ok:
        raise WebhookError(f'le service a répondu {resp.status_code}')


def _build_payload(wh_type: str, event: str, data: dict) -> dict:
    subject = ' · '.join(str(data[k]) for k in ('rule_name', 'node', 'cluster_id') if data.get(k))
    if data.get('vmid') is not None:
        subject = f"VM {data['vmid']} · {subject}"
    details = json.dumps(data, indent=2, ensure_ascii=False)
    if wh_type == 'slack':
        return {'text': f'*{event}* — {subject}\n```{details}```'}
    if wh_type == 'discord':
        return {'content': f'**{event}** — {subject}', 'embeds': [{'description': f'```{details}```'[:4000]}]}
    return {'event': event, 'ts': datetime.now(timezone.utc).isoformat(), 'data': data}
