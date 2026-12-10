# -*- coding: utf-8 -*-
"""
Harmony part en production sans aucune donnée de démo.
"""

import re
from pathlib import Path

HARMONY = Path(__file__).parents[1] / 'harmony'

def test_no_new_demo_data():
    found = sorted(
        p.relative_to(HARMONY).as_posix() for p in HARMONY.rglob('*.py')
        if re.search(r'demo|démo|\brandom\.\w+\(', p.read_text(), re.I))
    assert found == []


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
