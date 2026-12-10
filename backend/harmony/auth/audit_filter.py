# -*- coding: utf-8 -*-
"""
Harmony — résumé des requêtes pour le journal d'audit, sans secret.

Liste blanche : seules les valeurs des champs ci-dessous sont conservées, les
autres sont masquées. Un nouveau champ sensible est donc masqué d'office.
"""

import json

MASK = '***'
MAX_LENGTH = 200
MAX_VALUE_LENGTH = 100

LOGGED_FIELDS = frozenset({
    'action', 'type', 'name', 'username', 'role', 'enabled', 'status', 'severity',
    'cluster_id', 'node', 'vmid', 'vm_id', 'vm_name', 'vm_type', 'vmtype', 'newid',
    'source_cluster', 'source_node', 'target_cluster', 'target_node', 'target_vmid',
    'userid', 'poolid', 'playbook_id', 'script_id', 'script_name',
    'storage', 'volid', 'snapname', 'snap_name', 'zone', 'vnet', 'bridge',
    'host', 'port', 'memory', 'cores', 'disk_size', 'start', 'full', 'online',
    'metric', 'threshold', 'hour', 'minute', 'retention_days', 'mode',
})


def _loggable(value) -> bool:
    if isinstance(value, str):
        # Une URL peut contenir des identifiants ou un jeton
        return len(value) <= MAX_VALUE_LENGTH and '://' not in value
    return value is None or isinstance(value, (bool, int, float))


def summarize_body(data) -> str:
    """Résumé d'un corps JSON ; '' si ce n'est pas un objet ou s'il est vide."""
    if not isinstance(data, dict) or not data:
        return ''
    safe = {k: v if k in LOGGED_FIELDS and _loggable(v) else MASK for k, v in data.items()}
    text = json.dumps(safe, ensure_ascii=False)[:MAX_LENGTH]
    # SQLite refuse l'Unicode invalide : une requête piégée échapperait au journal
    return text.encode('utf-8', 'replace').decode()


def clean_summary(summary: str) -> str:
    """Remasque un résumé déjà enregistré ; '' s'il est illisible (tronqué)."""
    try:
        return summarize_body(json.loads(summary))
    except ValueError:
        return ''
