# -*- coding: utf-8 -*-
"""Tâches cron : ajouter, modifier, supprimer, sans écraser ce qui a changé entre-temps."""

import hashlib
import re

import pytest

from harmony.api import cron_manager

URL = '/api/crons/cc/n1'
START = 'MAILTO=ops\n# sauvegarde\n0 3 * * * /bin/save   --all\n@reboot /bin/up\n'


class Node:
    """Crontabs d'un nœud, comme `crontab` les traiterait."""

    def __init__(self):
        self.tabs = {'root': START}
        self.scripts, self.refuse, self.before_write = [], None, None

    def ssh(self, cluster_id, command, node=None, timeout=8):
        assert (cluster_id, node) == ('cc', 'n1')
        read = re.fullmatch(r'crontab -l -u (\w+) 2>/dev/null', command)
        if read:
            return self.tabs.get(read[1], ''), ''
        self.scripts.append(command)
        if self.before_write:
            self.before_write()
        user, seen = re.search(r'crontab -l -u (\w+) .*= "(\w+)"', command).groups()
        if hashlib.sha256(self.tabs.get(user, '').encode()).hexdigest() != seen:
            return 'HARMONY-CHANGED\n', ''
        if self.refuse:
            return '', self.refuse
        end = re.search(r"<<'(HARMONY_CRON_\w+)'", command)[1]
        self.tabs[user] = command.split('\n', 1)[1].rsplit(end + '\n', 1)[0]
        return 'HARMONY-OK\n', ''


@pytest.fixture()
def node(client, monkeypatch):
    fake = Node()
    monkeypatch.setattr(cron_manager, 'ssh_exec', fake.ssh)
    return fake


def cron_id(schedule, command, user='root'):
    return cron_manager._cron_id('n1', user, schedule, command)


SAVE = f"{URL}/root/{cron_id('0 3 * * *', '/bin/save --all')}"


def test_add(client, node):
    r = client.post(URL, json={'user': 'root', 'schedule': ' */5  * * * * ', 'command': '/bin/check'})
    assert r.status_code == 201 and r.get_json()['schedule'] == '*/5 * * * *'
    assert node.tabs['root'] == START + '*/5 * * * * /bin/check\n'


def test_add_to_an_account_without_crontab(client, node):
    client.post(URL, json={'user': 'bob', 'schedule': '@daily', 'command': 'x'})
    assert node.tabs['bob'] == '@daily x\n'


def test_change_keeps_the_rest(client, node):
    r = client.put(SAVE, json={'schedule': '30 2 * * 1-5', 'command': '/bin/save --all'})
    assert r.status_code == 200
    assert node.tabs['root'] == 'MAILTO=ops\n# sauvegarde\n30 2 * * 1-5 /bin/save --all\n@reboot /bin/up\n'


def test_delete(client, node):
    assert client.delete(f"{URL}/root/{cron_id('@reboot', '/bin/up')}").status_code == 200
    assert node.tabs['root'] == 'MAILTO=ops\n# sauvegarde\n0 3 * * * /bin/save   --all\n'


def test_gone_task_is_a_conflict(client, node):
    r = client.delete(f"{URL}/root/{cron_id('@daily', '/bin/absent')}")
    assert r.status_code == 409 and node.scripts == []


def test_crontab_changed_meanwhile_is_not_overwritten(client, node):
    def someone_else():
        node.tabs['root'] += '@hourly /bin/autre\n'
    node.before_write = someone_else
    r = client.delete(SAVE)
    assert r.status_code == 409 and 'entre-temps' in r.get_json()['error']
    assert '/bin/autre' in node.tabs['root'] and '/bin/save' in node.tabs['root']


def test_refusal_of_crontab_is_shown(client, node):
    node.refuse = '"-":1: bad minute\nerrors in crontab file, can\'t install.'
    r = client.post(URL, json={'schedule': '0 3 * * *', 'command': 'x'})
    assert r.status_code == 502 and 'bad minute' in r.get_json()['error']


@pytest.mark.parametrize('body', [
    {'schedule': '0 3 * *', 'command': 'x'}, {'schedule': '0 3 * * * *', 'command': 'x'},
    {'schedule': '0 3 * * $(id)', 'command': 'x'}, {'schedule': '@sometimes', 'command': 'x'},
    {'schedule': '@daily', 'command': ''}, {'schedule': '@daily', 'command': 'a\nb'},
    {'schedule': '@daily', 'command': 'x', 'user': 'root; reboot'}, {'schedule': 3, 'command': 'x'}])
def test_wrong_task_is_refused(client, node, body):
    assert client.post(URL, json=body).status_code == 400
    assert node.scripts == []


def test_wrong_account_in_the_address_is_refused(client, node):
    assert client.delete(f'{URL}/ro$ot/abc').status_code == 400


def test_system_crontab_is_not_editable(client, node, monkeypatch):
    monkeypatch.setattr(cron_manager, 'ssh_read', lambda *a, **k: 'root\t@daily /bin/a\n---SPLIT---\n0 1 * * * root /bin/b\n')
    monkeypatch.setattr(cron_manager.mgr, 'require', lambda _: None)
    crons = client.get('/api/crons/cc?node=n1').get_json()
    assert [(c['command'], c['editable']) for c in crons] == [('/bin/a', True), ('/bin/b', False)]
