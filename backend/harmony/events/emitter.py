# -*- coding: utf-8 -*-
"""Émet des webhooks sur les événements VM."""

import threading
import json
import logging
import requests
from datetime import datetime

log = logging.getLogger('harmony.events')

EVENTS = {
    'vm.start', 'vm.stop', 'vm.reboot', 'vm.shutdown',
    'vm.snapshot', 'vm.backup', 'vm.clone',
    'alert.fired', 'migration.done', 'migration.error'
}


def emit(event: str, data: dict):
    """Émet un événement vers tous les webhooks abonnés."""
    from harmony import db
    webhooks = db.load_event_webhooks()
    for wh in webhooks:
        if not wh['enabled']:
            continue
        subscribed = json.loads(wh.get('events') or '[]')
        if event not in subscribed and '*' not in subscribed:
            continue
        threading.Thread(
            target=_fire_webhook,
            args=(wh, event, data),
            daemon=True,
        ).start()


def _fire_webhook(wh: dict, event: str, data: dict):
    payload = _build_payload(wh['webhook_type'], event, data)
    try:
        requests.post(wh['url'], json=payload, timeout=10)
        log.info(f"[events] Webhook {wh['name']} fired for {event}")
    except Exception as e:
        log.warning(f"[events] Webhook {wh['name']} failed: {e}")


def _build_payload(wh_type: str, event: str, data: dict) -> dict:
    ts = datetime.utcnow().isoformat()
    if wh_type == 'slack':
        return {
            'text': (
                f":bell: *{event}* — {data.get('vm_name', '?')} "
                f"({data.get('cluster_id', '?')})\n{json.dumps(data)}"
            )
        }
    elif wh_type == 'discord':
        return {
            'content': f"**{event}** — {data.get('vm_name', '?')}",
            'embeds': [{'description': json.dumps(data, indent=2)}],
        }
    return {'event': event, 'ts': ts, 'data': data}
