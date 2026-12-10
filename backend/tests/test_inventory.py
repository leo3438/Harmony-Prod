# -*- coding: utf-8 -*-
"""CMDB et journal des changements : conservés en base."""

import os

import pytest

from conftest import PASSWORD, bearer
from harmony import db

BAD = [None, [], 'x', {}, {'vm_name': ' ', 'title': ' '}, {'vm_name': 5, 'title': 5},
       {'vm_name': 'x' * 10_001, 'title': 'x' * 10_001}]


@pytest.fixture(autouse=True)
def clean(client):
    yield
    for e in db.list_cmdb_entries():
        db.delete_cmdb_entry(e['id'])
    for c in db.list_changes():
        db.delete_change(c['id'])


def restart():
    db.init(os.environ['HARMONY_DATA_DIR'])


# ── CMDB ─────────────────────────────────────────────────────────────────────

def test_cmdb_survives_a_restart(client):
    r = client.post('/api/cmdb', json={'vm_name': 'web', 'vmid': 100, 'owner': 'Équipe', 'notes': "l'été\n2"})
    assert r.status_code == 201
    restart()
    entry, = client.get('/api/cmdb').get_json()
    assert entry == r.get_json() == client.get(f"/api/cmdb/{entry['id']}").get_json()
    assert (entry['vm_name'], entry['vmid'], entry['owner'], entry['notes']) == ('web', 100, 'Équipe', "l'été\n2")
    assert entry['tags'] == '' and entry['updated_at'].endswith('+00:00')


def test_cmdb_edit_and_delete(client):
    entry = client.post('/api/cmdb', json={'vm_name': 'web', 'owner': 'A'}).get_json()
    url = f"/api/cmdb/{entry['id']}"
    r = client.put(url, json={**entry, 'owner': 'B', 'id': 'autre', 'inconnu': 'x'})
    assert r.status_code == 200 and r.get_json()['id'] == entry['id']
    stored, = db.list_cmdb_entries()
    assert stored['owner'] == 'B' and 'inconnu' not in stored
    assert client.delete(url).status_code == 200
    assert db.list_cmdb_entries() == []
    for call in (client.get, client.delete, client.put):
        assert call(url).status_code == 404


def test_cmdb_search(client):
    client.post('/api/cmdb', json={'vm_name': 'Web'})
    client.post('/api/cmdb', json={'vm_name': 'db', 'tags': 'prod'})
    names = lambda q: [e['vm_name'] for e in client.get('/api/cmdb', query_string={'q': q}).get_json()]  # noqa: E731
    assert (names('web'), names('PROD'), names(''), names('rien')) == (['Web'], ['db'], ['db', 'Web'], [])


@pytest.mark.parametrize('body', BAD + [{'vm_name': 'a', 'vmid': v} for v in ('1', -1, True, 10 ** 30)])
def test_cmdb_refuses(client, body):
    assert client.post('/api/cmdb', json=body).status_code == 400
    assert db.list_cmdb_entries() == []


# ── Journal des changements ──────────────────────────────────────────────────

def test_changes_survive_a_restart(client):
    r = client.post('/api/changes', json={'title': 'Mise à jour', 'category': 'deploy', 'ticket': 'OPS-1'})
    assert r.status_code == 201
    client.post('/api/changes', json={'title': 'Suite'})
    restart()
    second, first = client.get('/api/changes').get_json()
    assert first == r.get_json() and second['title'] == 'Suite'
    assert (second['category'], second['severity'], second['status']) == ('config', 'medium', 'done')


def test_changes_filters(client):
    for body in ({'title': 'a', 'cluster_id': 'c1'}, {'title': 'b', 'cluster_id': 'c2'}, {'title': 'tous'}):
        client.post('/api/changes', json=body)
    titles = [c['title'] for c in client.get('/api/changes?cluster_id=c1').get_json()]
    assert sorted(titles) == ['a', 'tous']
    assert client.get('/api/changes?category=deploy').get_json() == []


def test_changes_delete(client):
    change = client.post('/api/changes', json={'title': 'a'}).get_json()
    assert client.delete(f"/api/changes/{change['id']}").status_code == 200
    assert client.delete(f"/api/changes/{change['id']}").status_code == 404


@pytest.mark.parametrize('body', BAD + [{'title': 'a', 'category': 'x'}, {'title': 'a', 'severity': 'x'}])
def test_changes_refuse(client, body):
    assert client.post('/api/changes', json=body).status_code == 400
    assert db.list_changes() == []


def test_author_defaults_to_the_account(anon):
    token = anon.post('/api/auth/login', json={'username': 'admin', 'password': PASSWORD}).get_json()['token']
    add = lambda **b: anon.post('/api/changes', headers=bearer(token), json={'title': 'a', **b}).get_json()['author']  # noqa: E731
    assert (add(), add(author='Alix')) == ('admin', 'Alix')
