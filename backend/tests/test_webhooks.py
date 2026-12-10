# -*- coding: utf-8 -*-
"""Webhooks : gestion, envoi, et événements réellement émis."""

import json
from types import SimpleNamespace

import pytest
import requests

from harmony import db
from harmony.alerts import evaluator
from harmony.events import emitter
from harmony.proxmox import manager as mgr

URL = '/api/event-webhooks'
SECRET = 'https://hooks.exemple.fr/JETON'
WH = {'name': 'mon-hook', 'url': SECRET, 'webhook_type': 'generic', 'events': ['vm.start']}


@pytest.fixture(autouse=True)
def no_webhook():
    yield
    for wh in db.load_event_webhooks():
        db.delete_event_webhook(wh['id'])


@pytest.fixture()
def posted(monkeypatch):
    """Requêtes envoyées aux services ; `posted.status` choisit leur réponse."""
    state = SimpleNamespace(calls=[], status=200, down=False)

    def post(url, json, timeout):
        if state.down:
            raise requests.ConnectionError(f'échec vers {url}')
        state.calls.append((url, json))
        return SimpleNamespace(ok=state.status < 400, status_code=state.status)
    monkeypatch.setattr(emitter.requests, 'post', post)
    # Envoi immédiat, pour pouvoir vérifier
    monkeypatch.setattr(emitter.threading, 'Thread', lambda target, args=(), **_: SimpleNamespace(start=lambda: target(*args)))
    return state


@pytest.fixture()
def emitted(monkeypatch):
    events = []
    monkeypatch.setattr(emitter, 'emit', lambda event, data: events.append((event, data)))
    return events


def test_create_list_toggle_delete(client):
    wh = client.post(URL, json=WH).get_json()
    assert (wh['name'], wh['events'], wh['enabled']) == ('mon-hook', ['vm.start'], True)
    assert client.get(URL).get_json() == [wh]
    assert client.patch(f"{URL}/{wh['id']}", json={'enabled': False}).get_json()['enabled'] is False
    assert client.get(URL).get_json()[0]['enabled'] is False
    assert client.delete(f"{URL}/{wh['id']}").status_code == 200
    assert client.get(URL).get_json() == []


@pytest.mark.parametrize('change', [
    {'name': ' '}, {'url': 'ftp://x'}, {'url': 'http://'}, {'url': None}, {'webhook_type': 'fax'},
    {'events': []}, {'events': ['vm.inconnu']}, {'events': 'vm.start'}])
def test_refuses_a_wrong_webhook(client, change):
    assert client.post(URL, json={**WH, **change}).status_code == 400
    assert db.load_event_webhooks() == []


@pytest.mark.parametrize('method,path', [('PATCH', ''), ('DELETE', ''), ('POST', '/test')])
def test_unknown_webhook(client, method, path):
    assert client.open(f'{URL}/inconnu{path}', method=method, json={'enabled': True}).status_code == 404


def test_toggle_wants_a_boolean(client):
    wh = client.post(URL, json=WH).get_json()
    assert client.patch(f"{URL}/{wh['id']}", json={'enabled': 'non'}).status_code == 400


def test_test_only_calls_the_chosen_webhook(client, posted):
    wh = client.post(URL, json=WH).get_json()
    client.post(URL, json={**WH, 'url': 'https://autre.fr'})
    assert client.post(f"{URL}/{wh['id']}/test").status_code == 200
    (url, body), = posted.calls
    assert url == SECRET and body['event'] == 'test'


@pytest.mark.parametrize('failure,reason', [
    ({'status': 404}, 'le service a répondu 404'),
    ({'down': True}, 'service injoignable (ConnectionError)')])
def test_failed_test_says_why_without_the_secret_url(client, posted, failure, reason):
    wh = client.post(URL, json=WH).get_json()
    vars(posted).update(failure)
    r = client.post(f"{URL}/{wh['id']}/test")
    assert (r.status_code, r.get_json()) == (502, {'error': reason})


def test_only_subscribed_and_enabled_webhooks_are_called(client, posted):
    client.post(URL, json=WH)
    client.post(URL, json={**WH, 'events': ['vm.stop']})
    off = client.post(URL, json=WH).get_json()
    client.patch(f"{URL}/{off['id']}", json={'enabled': False})
    emitter.emit_vm('start', 'c', 'n1', 'qemu', 100)
    assert [url for url, _ in posted.calls] == [SECRET]


def test_a_broken_webhook_never_breaks_the_action(client, posted, monkeypatch):
    client.post(URL, json=WH)
    posted.down = True
    emitter.emit('vm.start', {'vmid': 1})

    def broken():
        raise RuntimeError('base illisible')
    monkeypatch.setattr(db, 'load_event_webhooks', broken)
    emitter.emit('vm.start', {'vmid': 1})


@pytest.mark.parametrize('kind,field', [('slack', 'text'), ('discord', 'content')])
def test_chat_message_names_the_vm(kind, field):
    body = emitter._build_payload(kind, 'vm.start', {'vmid': 100, 'node': 'n1', 'cluster_id': 'c'})
    assert 'vm.start' in body[field] and 'VM 100 · n1 · c' in body[field]
    json.dumps(body)


# ── Événements émis ─────────────────────────────────────────────────────────

class Pve:
    refuse = False

    def __getattr__(self, name):
        def call(*a, **k):
            if self.refuse:
                raise RuntimeError('refusé')
            return 'UPID:x'
        return call

    def get_type(self):
        return 'proxmox'


@pytest.fixture()
def pve():
    fake = Pve()
    mgr.register('cw', fake)
    yield fake
    mgr.unregister('cw')


VM = '/api/clusters/cw/vms/qemu/100'
ACTIONS = [
    ('vm.snapshot', f'{VM}/snapshots', {'node': 'n1', 'snapname': 's'}),
    ('vm.backup', f'{VM}/backups', {'node': 'n1', 'storage': 'nas'}),
    ('vm.clone', f'{VM}/clone', {'node': 'n1', 'newid': 101}),
]


@pytest.mark.parametrize('event,url,body', ACTIONS)
def test_actions_emit_their_event(client, pve, emitted, event, url, body):
    assert client.post(url, json=body).status_code == 200
    (name, data), = emitted
    assert name == event and (data['vmid'], data['node'], data['cluster_id']) == (100, 'n1', 'cw')


@pytest.mark.parametrize('event,url,body', ACTIONS)
def test_refused_actions_emit_nothing(client, pve, emitted, event, url, body):
    pve.refuse = True
    assert client.post(url, json=body).status_code == 500
    assert emitted == []


def test_alerts_emit_when_they_start_and_when_they_end(emitted, monkeypatch):
    cpu = {'value': 0.95}
    monkeypatch.setattr(evaluator.mgr, 'get', lambda _: SimpleNamespace(
        cluster_resources=lambda _: [{'node': 'n1', 'cpu': cpu['value']}]))
    monkeypatch.setattr(db, 'load_alert_rules', lambda: [{
        'id': 'r-wh', 'name': 'CPU haut', 'cluster_id': 'cw', 'node': None, 'metric': 'cpu',
        'threshold': 90, 'severity': 'warning', 'enabled': 1}])
    evaluator.evaluate_once()
    evaluator.evaluate_once()
    assert [e for e, _ in emitted] == ['alert.fired']
    cpu['value'] = 0.1
    evaluator.evaluate_once()
    assert [e for e, _ in emitted] == ['alert.fired', 'alert.resolved']


@pytest.mark.parametrize('exit_status,event', [('OK', 'migration.done'), ('plus de place', 'migration.error')])
def test_migration_event_tells_how_it_ended(client, pve, emitted, monkeypatch, exit_status, event):
    monkeypatch.setattr(emitter.threading, 'Thread', lambda target, **_: SimpleNamespace(start=target))
    pve.task_status = lambda *_: {'status': 'stopped', 'exitstatus': exit_status}
    r = client.post(f'{VM}/migrate', json={'node': 'n1', 'target': 'n2'})
    assert r.status_code == 200 and [e for e, _ in emitted] == [event]
