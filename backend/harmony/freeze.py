# -*- coding: utf-8 -*-
"""
Harmony — gel des changements : un gel « hard » bloque tout ce qui agit sur les VM.

Dans le doute (gel illisible), on bloque aussi.
Les opérations déjà lancées vont au bout.
"""

import logging
from datetime import datetime, timezone

from flask import jsonify, request

from harmony import db

logger = logging.getLogger('harmony.freeze')

# Toute écriture sous /vms/ est bloquée, sauf celles-ci, qui ne changent pas la VM
ALLOWED = frozenset({
    'backups.create_backup', 'config_drift.take_snapshot', 'discovery.run_discovery',
    'pfsense.connect_pfsense', 'vm_notes.post_note', 'vm_notes.delete_note',
    'vm_yaml.check_yaml',  # simulation : ne crée rien
})
# Agissent sur des VM sans avoir /vms/ dans leur adresse
ALSO_BLOCKED = frozenset({
    'provision.create', 'restore_wizard.execute_restore', 'migration.start',
    'crossmigration.create_job', 'rolling_update.start_rolling_update',
    'maintenance.start_maintenance', 'backups.delete_backup',
})


class Frozen(Exception):
    """Action bloquée."""

    def __init__(self, message: str, status: int):
        super().__init__(message)
        self.status = status


def _local(utc: str) -> str:
    return datetime.fromisoformat(utc).replace(tzinfo=timezone.utc).astimezone().strftime('%d/%m/%Y %H:%M')


def check():
    """Lève Frozen si les changements sont gelés, ou si on ne peut pas le savoir."""
    try:
        freeze = db.get_active_freeze()
        if not freeze or freeze['severity'] != 'hard':
            return
        message = f"Gel des changements « {freeze['title']} » : actions bloquées jusqu'au {_local(freeze['end_dt'])}"
    except Exception as e:
        logger.error(f'[freeze] gel illisible : {e}')
        raise Frozen('Impossible de vérifier le gel des changements : action bloquée par prudence', 503) from None
    raise Frozen(message, 423)


def blocks(endpoint: str, rule: str, method: str) -> bool:
    if method in ('GET', 'HEAD', 'OPTIONS') or endpoint in ALLOWED:
        return False
    return '/vms/' in rule or endpoint in ALSO_BLOCKED


def init_freeze(app):
    """À appeler après init_guard() : un visiteur non connecté ne doit rien apprendre du gel."""
    @app.before_request
    def _block_changes():
        if request.url_rule is None or not blocks(request.endpoint, request.url_rule.rule, request.method):
            return None
        try:
            check()
        except Frozen as e:
            return jsonify({'error': str(e)}), e.status
        return None
