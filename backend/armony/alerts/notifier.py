# -*- coding: utf-8 -*-
"""
ArmonyProx — envoi de notifications webhook.

Supporte : generic (HTTP POST JSON), Slack (incoming webhook), Discord.
"""

import logging
import requests

logger = logging.getLogger('armony.alerts.notifier')

METRIC_LABELS = {
    'cpu':  'CPU',
    'mem':  'RAM',
    'disk': 'Disque',
    'swap': 'Swap',
}

SEVERITY_EMOJI = {
    'warning':  '⚠️',
    'critical': '🔴',
}


def _build_payload(webhook_type: str, event: dict) -> dict:
    metric  = METRIC_LABELS.get(event['metric'], event['metric'])
    node    = event['node']
    value   = event['value']
    thresh  = event['threshold']
    sev     = event['severity']
    name    = event['rule_name']
    status  = event['status']
    emoji   = SEVERITY_EMOJI.get(sev, '⚠️') if status == 'active' else '✅'

    if status == 'active':
        title = f"{emoji} Alerte {sev} — {name}"
        text  = f"{metric} sur {node} : {value:.1f}% (seuil : {thresh}%)"
    else:
        title = f"✅ Résolu — {name}"
        text  = f"{metric} sur {node} est revenu sous {thresh}% ({value:.1f}%)"

    if webhook_type == 'slack':
        return {
            'text': f'*{title}*\n{text}',
            'attachments': [{
                'color': '#ef4444' if sev == 'critical' and status == 'active'
                         else '#f59e0b' if status == 'active' else '#10b981',
                'text': text,
            }]
        }
    elif webhook_type == 'discord':
        color = 0xef4444 if sev == 'critical' and status == 'active' \
                else 0xf59e0b if status == 'active' else 0x10b981
        return {
            'embeds': [{
                'title': title,
                'description': text,
                'color': color,
            }]
        }
    else:
        # Generic JSON
        return {
            'title':     title,
            'text':      text,
            'event':     event,
        }


def send_webhook(webhook_url: str, webhook_type: str, event: dict):
    if not webhook_url:
        return
    try:
        payload = _build_payload(webhook_type or 'generic', event)
        resp = requests.post(webhook_url, json=payload, timeout=10)
        resp.raise_for_status()
        logger.info(f'Webhook envoyé pour alerte {event["id"]} -> {resp.status_code}')
    except Exception as e:
        logger.warning(f'Webhook échec pour alerte {event["id"]}: {e}')
