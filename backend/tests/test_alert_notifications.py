"""Alertes : durée avant ouverture, envoi aux canaux de la règle, messages, secrets."""

from types import SimpleNamespace

import pytest
import requests

from harmony import db
from harmony.alerts import evaluator
from harmony.notification import sender

TOKEN = '123456:SECRET-DU-BOT'
SLACK = 'https://hooks.slack.com/services/T0/B0/SECRET'


@pytest.fixture(autouse=True)
def clean(app):
    evaluator._exceeded_since.clear()
    yield
    for ch in db.load_notification_channels():
        db.delete_notification_channel(ch['id'])
    for rule in db.load_alert_rules():
        db.delete_alert_rule(rule['id'])
    for event in db.load_alert_events():
        db.save_alert_event({**event, 'status': 'resolved'})


@pytest.fixture()
def sent(monkeypatch):
    """Messages réellement envoyés, par canal ; `sent.broken` : types de canal en panne."""
    state = SimpleNamespace(messages=[], broken=set())

    def send(kind):
        def _send(config, subject, body):
            if kind in state.broken:
                raise sender.NotificationError(f'{kind} en panne')
            state.messages.append((kind, subject, body))
        return _send
    monkeypatch.setattr(sender, 'SENDERS', {k: send(k) for k in ('email', 'telegram', 'slack')})
    return state


@pytest.fixture()
def clock(monkeypatch):
    now = SimpleNamespace(t=1000.0)
    monkeypatch.setattr(evaluator, '_clock', lambda: now.t)
    return now


@pytest.fixture()
def cpu(monkeypatch):
    value = SimpleNamespace(v=0.95)
    monkeypatch.setattr(evaluator.mgr, 'get', lambda _: SimpleNamespace(
        cluster_resources=lambda _: [{'node': 'n1', 'cpu': value.v}]))
    monkeypatch.setattr(evaluator.emitter, 'emit', lambda *a: None)
    return value


def channel(kind, enabled=True, **config):
    cid = f'ch-{kind}-{len(db.load_notification_channels())}'
    db.save_notification_channel({'id': cid, 'type': kind, 'config': config, 'enabled': enabled})
    return cid


def rule(**extra):
    r = {'id': 'r1', 'name': 'CPU haut', 'cluster_id': 'c1', 'node': None, 'metric': 'cpu',
         'threshold': 90, 'severity': 'critical', 'enabled': 1, 'created_at': '2026-01-01',
         'duration_minutes': 0, 'channel_ids': [], **extra}
    db.save_alert_rule(r)
    return r


def active():
    return db.load_alert_events(status='active')


# ── Durée ────────────────────────────────────────────────────────────────────

def test_opens_at_once_without_duration(cpu, clock, sent):
    rule()
    evaluator.evaluate_once()
    assert len(active()) == 1


def test_waits_for_the_duration(cpu, clock, sent):
    rule(duration_minutes=5)
    evaluator.evaluate_once()
    clock.t += 4 * 60
    evaluator.evaluate_once()
    assert active() == []
    clock.t += 60
    evaluator.evaluate_once()
    assert len(active()) == 1


def test_a_dip_below_the_threshold_restarts_the_wait(cpu, clock, sent):
    rule(duration_minutes=5)
    evaluator.evaluate_once()
    clock.t += 4 * 60
    cpu.v = 0.5
    evaluator.evaluate_once()
    cpu.v = 0.95
    clock.t += 60
    evaluator.evaluate_once()
    clock.t += 4 * 60
    evaluator.evaluate_once()
    assert active() == []


# ── Canaux ───────────────────────────────────────────────────────────────────

def test_only_the_rule_channels_are_told_when_it_opens_and_closes(cpu, clock, sent):
    mail, tg = channel('email', to='a@exemple.fr'), channel('telegram')
    channel('slack')  # pas dans la règle
    rule(channel_ids=[mail, tg])
    evaluator.evaluate_once()
    evaluator.evaluate_once()  # toujours ouverte : pas de second message
    assert [k for k, *_ in sent.messages] == ['email', 'telegram']
    cpu.v = 0.2
    evaluator.evaluate_once()
    assert [k for k, *_ in sent.messages] == ['email', 'telegram', 'email', 'telegram']
    assert sent.messages[2][1] == '[Harmony] Résolu : CPU haut (n1)'


def test_disabled_channels_stay_silent(cpu, clock, sent):
    rule(channel_ids=[channel('email', enabled=False)])
    evaluator.evaluate_once()
    assert sent.messages == []


def test_a_broken_channel_does_not_stop_the_others(cpu, clock, sent):
    sent.broken = {'email'}
    rule(channel_ids=[channel('email'), channel('slack')])
    evaluator.evaluate_once()
    assert [k for k, *_ in sent.messages] == ['slack'] and len(active()) == 1


def test_message_says_what_where_and_since_when(cpu, clock, sent):
    rule(duration_minutes=5, channel_ids=[channel('email')])
    evaluator.evaluate_once()
    clock.t += 5 * 60
    evaluator.evaluate_once()
    (_, subject, body), = sent.messages
    assert subject == '[Harmony] Alerte critique : CPU haut (n1)'
    assert body.startswith('Le processeur du nœud n1 (cluster c1) est à 95 %, au-dessus du seuil '
                           'de 90 %, depuis au moins 5 min.')


# ── API des règles ───────────────────────────────────────────────────────────

BODY = {'name': 'Disque', 'cluster_id': 'c1', 'metric': 'disk', 'threshold': 85}


def test_rule_keeps_its_duration_and_channels(client):
    ch = channel('email')
    r = client.post('/api/alerts/rules', json={**BODY, 'duration_minutes': 5, 'channel_ids': [ch]})
    assert r.status_code == 201
    saved, = db.load_alert_rules()
    assert (saved['duration_minutes'], saved['channel_ids']) == (5, [ch])
    r = client.put(f"/api/alerts/rules/{saved['id']}", json={**BODY, 'duration_minutes': 10})
    again, = db.load_alert_rules()
    assert (again['duration_minutes'], again['channel_ids'], again['created_at']) == (10, [], saved['created_at'])


@pytest.mark.parametrize('extra', [
    {'duration_minutes': -1}, {'duration_minutes': 2000}, {'duration_minutes': '5'},
    {'duration_minutes': True}, {'channel_ids': 'ch'}, {'channel_ids': ['inconnu']},
])
def test_rule_refuses_bad_values(client, extra):
    r = client.post('/api/alerts/rules', json={**BODY, **extra})
    assert r.status_code == 400 and r.get_json()['error']


def test_unknown_rule_cannot_be_updated(client):
    assert client.put('/api/alerts/rules/absente', json=BODY).status_code == 404


# ── Envoi réel et secrets ────────────────────────────────────────────────────

@pytest.fixture()
def http(monkeypatch):
    state = SimpleNamespace(calls=[], status=200, error=None)

    def post(url, json, timeout):
        if state.error:
            raise state.error(f'échec vers {url}')
        state.calls.append((url, json))
        return SimpleNamespace(ok=state.status < 400, status_code=state.status)
    monkeypatch.setattr(sender.requests, 'post', post)
    return state


def test_telegram_and_slack_messages(http):
    sender.dispatch({'type': 'telegram', 'config': {'bot_token': TOKEN, 'chat_id': '42'}}, 'Sujet', 'Texte')
    sender.dispatch({'type': 'slack', 'config': {'webhook_url': SLACK}}, 'Sujet', 'Texte')
    assert http.calls == [(f'https://api.telegram.org/bot{TOKEN}/sendMessage', {'chat_id': '42', 'text': 'Sujet\n\nTexte'}),
                          (SLACK, {'text': '*Sujet*\nTexte'})]


@pytest.mark.parametrize('failure,reason', [
    ({'status': 401}, 'HTTP 401'),
    ({'error': requests.ConnectionError}, 'service injoignable'),
    ({'error': requests.Timeout}, 'pas de réponse'),
])
@pytest.mark.parametrize('kind,config', [
    ('telegram', {'bot_token': TOKEN, 'chat_id': '42'}),
    ('slack', {'webhook_url': SLACK}),
])
def test_a_failure_says_why_without_the_secret(http, failure, reason, kind, config):
    vars(http).update(failure)
    with pytest.raises(sender.NotificationError) as e:
        sender.dispatch({'type': kind, 'config': config}, 'Sujet', 'Texte')
    assert reason in str(e.value) and 'SECRET' not in str(e.value)


def test_test_button_gives_the_reason(client, http):
    http.status = 404
    ch = channel('telegram', bot_token=TOKEN, chat_id='42')
    r = client.post(f'/api/notifications/channels/{ch}/test')
    assert (r.status_code, r.get_json()) == (502, {'error': 'Telegram : HTTP 404'})
    http.status = 200
    assert client.post(f'/api/notifications/channels/{ch}/test').status_code == 200


def test_channel_list_hides_secrets(client):
    channel('telegram', bot_token=TOKEN, chat_id='42')
    channel('slack', webhook_url=SLACK)
    listed = client.get('/api/notifications/channels').get_json()['channels']
    assert 'SECRET' not in str(listed)
    assert listed[0]['config'] == {'bot_token': '***', 'chat_id': '42'}


def test_channel_creation_checks_its_input(client):
    assert client.post('/api/notifications/channels', json={'type': 'fax', 'config': {}}).status_code == 400
    assert client.post('/api/notifications/channels', json={'type': 'email', 'config': 'x'}).status_code == 400
    r = client.post('/api/notifications/channels', json={'type': 'email', 'config': {'to': 'a@exemple.fr'}})
    assert r.status_code == 201
    assert db.get_notification_channel(r.get_json()['id'])['config'] == {'to': 'a@exemple.fr'}
