# -*- coding: utf-8 -*-
"""
Un secret rangé dans un réglage ne ressort par aucune route de lecture de l'API.
Chaque secret porte une marque, puis toutes les routes GET sont lues en admin.
"""

import json
import re

import pytest

from conftest import PASSWORD, bearer
from harmony import db

MARK = 'FUITE-'
DEAD = 'http://127.0.0.1:9'  # port fermé : les appels sortants échouent tout de suite
SKIP = re.compile(r'stream|sse|events$|/ws|console|terminal|vnc|metrics', re.I)


def secret(name):
    return f'{MARK}{name}'


@pytest.fixture()
def seeded(secured_app):
    db.save_cluster('c-leak', 'fuites', '127.0.0.1', 9, 'password',
                    {'username': 'root@pam', 'password': secret('cluster')}, False)
    db.save_credential({'id': 'cr-leak', 'name': 'coffre', 'type': 'password', 'host': '127.0.0.1',
                        'port': 22, 'username': 'root', 'secret': secret('vault'), 'description': '',
                        'tags': '[]', 'created_at': '', 'last_used': ''})
    db.save_smtp_config({'host': '127.0.0.1', 'port': 9, 'username': 'u', 'password': secret('smtp'),
                         'use_tls': False, 'from_addr': 'h@exemple.fr'})
    db.save_zammad_config({'url': DEAD, 'token': secret('zammad'), 'enabled': 1})
    db.save_kb_config({'llm_provider': 'claude', 'claude_api_key': secret('kb')})
    db.save_oidc_config({'enabled': 0, 'client_id': 'c', 'client_secret': secret('oidc'), 'issuer': DEAD})
    db.save_pfsense_connection('c-leak:100', {'host': '127.0.0.1', 'password': secret('pfsense'), 'port': 9})
    db.save_notification_channel({'id': 'nc-leak', 'type': 'telegram',
                                  'config': json.dumps({'bot_token': secret('telegram'), 'chat_id': '1'})})
    db.save_k8s_cluster({'id': 'k-leak', 'cluster_id': 'c-leak', 'name': 'k', 'api_url': DEAD,
                         'token': secret('k8s'), 'kubeconfig': secret('kubeconfig')})
    db.save_plugin_settings('plugin-ldap', {'server': '127.0.0.1', 'bind_password': secret('ldap')})
    yield
    db.delete_cluster('c-leak')


def _urls(app):
    values = {'cluster_id': 'c-leak', 'cid': 'c-leak', 'node': 'n1', 'vm_type': 'qemu', 'kind': 'qemu',
              'vmid': '100', 'plugin_id': 'plugin-ldap', 'cred_id': 'cr-leak', 'id': 'x'}
    for rule in app.url_map.iter_rules():
        if 'GET' not in rule.methods or rule.websocket or SKIP.search(rule.rule) or not rule.rule.startswith('/api'):
            continue
        url = rule.rule
        for arg in rule.arguments:
            url = re.sub(rf'<(?:[a-z]+:)?{arg}>', values.get(arg, 'x'), url)
        yield url


def test_no_read_route_returns_a_secret(secured_app, seeded):
    from harmony.auth import manager
    headers = bearer(manager.authenticate('admin', PASSWORD))
    client = secured_app.test_client(use_cookies=False)
    leaks, read = [], 0
    for url in sorted(set(_urls(secured_app))):
        r = client.get(url, headers=headers)
        read += 1
        if MARK.encode() in r.get_data():
            leaks.append(url)
    assert read > 100
    assert leaks == []


@pytest.mark.parametrize('url', ['javascript:alert(1)', 'file:///etc/passwd', 'zammad.local'])
def test_zammad_address_must_be_a_web_address(secured_app, url):
    from harmony.auth import manager
    db.set_plugin_enabled('plugin-zammad', True)
    client = secured_app.test_client(use_cookies=False)
    headers = bearer(manager.authenticate('admin', PASSWORD))
    r = client.post('/api/zammad/config', headers=headers, json={'url': url, 'token': 't'})
    assert r.status_code == 400
    assert db.get_zammad_config().get('url') != url
