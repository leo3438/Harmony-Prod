"""Règles d'alerte sur les machines, vérifiées chaque minute comme celles des nœuds."""

from types import SimpleNamespace

import pytest

from harmony import db
from harmony.alerts import evaluator
from harmony.notification import sender


@pytest.fixture(autouse=True)
def clean(app, monkeypatch):
    evaluator._exceeded_since.clear()
    monkeypatch.setattr(evaluator.emitter, 'emit', lambda *a: None)
    yield
    for ch in db.load_notification_channels():
        db.delete_notification_channel(ch['id'])
    for rule in db.load_alert_rules():
        db.delete_alert_rule(rule['id'])
    for event in db.load_alert_events():
        db.save_alert_event({**event, 'status': 'resolved'})


@pytest.fixture()
def cluster(monkeypatch):
    """Un cluster avec deux machines et un modèle ; `cluster.vms` se modifie entre deux passages."""
    state = SimpleNamespace(asked=[], vms=[
        {'type': 'qemu', 'vmid': 101, 'name': 'web', 'node': 'pve1', 'cpu': 0.95, 'mem': 900, 'maxmem': 1000},
        {'type': 'lxc', 'vmid': 102, 'name': 'dns', 'node': 'pve2', 'cpu': 0.10, 'mem': 100, 'maxmem': 1000},
        {'type': 'qemu', 'vmid': 9000, 'name': 'modele', 'node': 'pve1', 'cpu': 0.99, 'template': 1},
    ])

    def resources(kind):
        state.asked.append(kind)
        return state.vms if kind == 'vm' else [{'node': 'pve1', 'cpu': 0.1}, {'node': 'pve2', 'cpu': 0.1}]
    monkeypatch.setattr(evaluator.mgr, 'get', lambda _: SimpleNamespace(cluster_resources=resources))
    return state


@pytest.fixture()
def sent(monkeypatch):
    messages = []
    monkeypatch.setattr(sender, 'SENDERS', {'email': lambda config, subject, body: messages.append((subject, body))})
    return messages


def rule(**extra):
    r = {'id': 'r1', 'name': 'CPU machine', 'cluster_id': 'c1', 'target': 'vm', 'node': None, 'vmid': None,
         'metric': 'cpu', 'threshold': 90, 'severity': 'warning', 'enabled': 1, 'created_at': '2026-01-01',
         'duration_minutes': 0, 'channel_ids': [], **extra}
    db.save_alert_rule(r)
    return r


def active():
    return db.load_alert_events(status='active')


def test_every_machine_is_watched_but_templates(cluster):
    rule()
    evaluator.evaluate_once()
    alert, = active()
    assert (alert['vmid'], alert['vm_name'], alert['node'], alert['value']) == ('101', 'web', 'pve1', 95)


def test_a_rule_can_watch_one_machine(cluster):
    rule(vmid='102', metric='mem', threshold=5)
    evaluator.evaluate_once()
    assert [a['vmid'] for a in active()] == ['102']


def test_a_rule_can_watch_the_machines_of_one_node(cluster):
    rule(node='pve2', threshold=5)
    evaluator.evaluate_once()
    assert [a['vmid'] for a in active()] == ['102']


def test_the_alert_follows_the_machine_when_it_moves(cluster):
    rule()
    evaluator.evaluate_once()
    cluster.vms[0]['node'] = 'pve2'
    evaluator.evaluate_once()
    alert, = active()
    assert alert['node'] == 'pve2'
    cluster.vms[0]['cpu'] = 0.2
    evaluator.evaluate_once()
    assert active() == []


def test_machines_are_only_read_when_a_rule_needs_them(cluster):
    rule(target='node', id='n1')
    evaluator.evaluate_once()
    assert cluster.asked == ['node']


def test_a_node_alert_and_a_machine_alert_do_not_mix(cluster):
    rule()
    rule(id='r2', target='node', threshold=5)
    evaluator.evaluate_once()
    assert sorted((a['rule_id'], a['vmid']) for a in active()) == [('r1', '101'), ('r2', None), ('r2', None)]


def test_message_names_the_machine(cluster, sent):
    db.save_notification_channel({'id': 'm', 'type': 'email', 'config': {'to': 'a@exemple.fr'}, 'enabled': 1})
    rule(channel_ids=['m'])
    evaluator.evaluate_once()
    (subject, body), = sent
    assert subject == '[Harmony] Alerte avertissement : CPU machine (web)'
    assert body.startswith('Le processeur de la machine web (101, sur pve1) (cluster c1) est à 95 %')


# ── API ──────────────────────────────────────────────────────────────────────

BODY = {'name': 'CPU web', 'cluster_id': 'c1', 'metric': 'cpu', 'threshold': 90, 'target': 'vm', 'vmid': '101'}


def test_machine_rule_is_saved(client):
    assert client.post('/api/alerts/rules', json=BODY).status_code == 201
    saved, = db.load_alert_rules()
    assert (saved['target'], saved['vmid']) == ('vm', '101')


def test_a_node_rule_keeps_no_machine(client):
    client.post('/api/alerts/rules', json={**BODY, 'target': 'node'})
    saved, = db.load_alert_rules()
    assert (saved['target'], saved['vmid']) == ('node', None)


@pytest.mark.parametrize('extra', [{'target': 'cluster'}, {'metric': 'disk'}, {'metric': 'swap'}, {'vmid': 'web'}])
def test_machine_rule_refuses_bad_values(client, extra):
    r = client.post('/api/alerts/rules', json={**BODY, **extra})
    assert r.status_code == 400 and r.get_json()['error']


def test_the_old_machine_rules_api_is_gone(client):
    assert client.get('/api/alert-rules').status_code == 404
