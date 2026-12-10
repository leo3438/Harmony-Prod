# -*- coding: utf-8 -*-
"""
Harmony part en production sans aucune donnée de démo.

La liste ci-dessous ne peut que raccourcir : en retirer un fichier une fois sa
démo supprimée.
"""

import re
from pathlib import Path

HARMONY = Path(__file__).parents[1] / 'harmony'

REMAINING = [
    'api/alert_rules.py',
    'api/assistant.py',
    'api/backup_calendar.py',
    'api/change_log.py',
    'api/cmdb.py',
    'api/config_drift.py',
    'api/console.py',
    'api/costs.py',
    'api/cron_manager.py',
    'api/dr_plans.py',
    'api/hw_health.py',
    'api/ipam.py',
    'api/knowledge_base.py',
    'api/kubernetes.py',
    'api/log_aggregation.py',
    'api/logstream.py',
    'api/maintenance.py',
    'api/node_health.py',
    'api/package_inventory.py',
    'api/patch_manager.py',
    'api/pfsense.py',
    'api/plugins_api.py',
    'api/port_scanner.py',
    'api/process_monitor.py',
    'api/restore_wizard.py',
    'api/rolling_update.py',
    'api/runbooks_api.py',
    'api/search.py',
    'api/sla.py',
    'api/systemd_services.py',
    'api/terraform.py',
    'api/timeline.py',
    'api/unix_users.py',
    'api/vm_yaml.py',
    'api/wireguard.py',
    'proxmox/client.py',
    'proxmox/ssh_exec.py',
]


def test_no_new_demo_data():
    found = sorted(
        p.relative_to(HARMONY).as_posix() for p in HARMONY.rglob('*.py')
        if re.search(r'demo|démo|\brandom\.\w+\(', p.read_text(), re.I))
    assert found == REMAINING


def test_health_score_is_not_invented(client):
    for path in ('/api/clusters/absent/health', '/api/clusters/absent/nodes/n/health-score'):
        assert client.get(path).status_code == 404


def test_zammad_tickets_are_not_invented(client, monkeypatch):
    from harmony import db
    monkeypatch.setattr(db, 'is_plugin_enabled', lambda _: True)
    for path in ('/api/zammad/tickets', '/api/zammad/tickets/vm/1'):
        assert client.get(path).status_code == 503
    # Un ticket ne doit pas sembler créé
    assert client.post('/api/zammad/tickets', json={'title': 't'}).status_code == 503
