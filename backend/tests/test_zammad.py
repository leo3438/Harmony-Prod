# -*- coding: utf-8 -*-
"""Zammad : les vrais tickets, et un échec qui se voit."""

from types import SimpleNamespace

import pytest

from harmony import db
from harmony.integrations import zammad_client

TICKET = {'id': 7, 'number': '31007', 'title': 'Disque plein', 'state': 'open',
          'created_at': '2026-12-01T10:00:00Z', 'updated_at': '2026-12-01T11:00:00Z'}


class Zammad:
    """Remplace le réseau ; garde les requêtes."""

    def __init__(self):
        self.calls, self.status, self.found = [], 200, [TICKET]

    def reply(self, data):
        return SimpleNamespace(status_code=self.status, json=lambda: data)

    def get(self, url, params=None, **_):
        self.calls.append(('GET', url, params))
        if self.status >= 400:
            return self.reply({'error': 'token invalide'})
        return self.reply(self.found)

    def post(self, url, json=None, **_):
        self.calls.append(('POST', url, json))
        if self.status >= 400:
            return self.reply({'error_human': 'Groupe inconnu'})
        return self.reply({'id': 8, 'number': 31008})


@pytest.fixture()
def zammad(client, monkeypatch):
    fake = Zammad()
    monkeypatch.setattr(zammad_client, 'requests', fake)
    monkeypatch.setattr(db, 'is_plugin_enabled', lambda _: True)
    db.save_zammad_config({'url': 'https://z.test/', 'token': 'tk', 'group_name': 'Infra',
                           'customer_email': 'ops@x.test', 'enabled': 1})
    yield fake
    db.save_zammad_config({'enabled': 0})


def test_open_harmony_tickets_are_listed(client, zammad):
    r = client.get('/api/zammad/tickets')
    assert r.get_json() == [{**TICKET, 'url': 'https://z.test/#ticket/zoom/7'}]
    _, url, params = zammad.calls[0]
    assert url == 'https://z.test/api/v1/tickets/search' and params['expand'] == 'true'
    assert params['query'].startswith('tags:harmony')


def test_tickets_of_a_vm(client, zammad):
    assert client.get('/api/zammad/tickets/vm/100').status_code == 200
    assert zammad.calls[0][2]['query'] == 'tags:vm-100'


def test_bare_ids_are_not_shown_as_no_ticket(client, zammad):
    zammad.found = {'tickets': [7], 'assets': {}}
    r = client.get('/api/zammad/tickets')
    assert r.status_code == 502 and 'illisible' in r.get_json()['error']


@pytest.mark.parametrize('path', ['/api/zammad/tickets', '/api/zammad/tickets/vm/1'])
def test_refused_read_is_an_error(client, zammad, path):
    zammad.status = 401
    r = client.get(path)
    assert r.status_code == 502 and 'HTTP 401 : token invalide' in r.get_json()['error']


def test_ticket_is_created_with_its_tags(client, zammad):
    r = client.post('/api/zammad/tickets', json={'title': 'Lent', 'body': 'b', 'vm_id': 100})
    assert r.status_code == 201
    assert r.get_json()['url'] == 'https://z.test/#ticket/zoom/8' and r.get_json()['number'] == '31008'
    (_, url, sent), = zammad.calls
    assert sent['tags'] == 'harmony,vm-100' and sent['group'] == 'Infra'
    assert sent['customer_id'] == 'guess:ops@x.test'


def test_refused_ticket_is_not_a_success(client, zammad):
    zammad.status = 422
    r = client.post('/api/zammad/tickets', json={'title': 'Lent'})
    assert r.status_code == 502 and 'Groupe inconnu' in r.get_json()['error']

