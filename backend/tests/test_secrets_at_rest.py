# -*- coding: utf-8 -*-
"""Aucun secret n'est lisible dans le fichier de la base."""

import re
import sqlite3

import pytest

from harmony import crypto, settings
from harmony.db import store

KEY, OTHER_KEY = 'a' * 64, 'b' * 64
S = 'TRES-SECRET'

# table : (écriture, lecture) ; l'écriture place S dans chaque colonne secrète
CASES = {
    'harmony_users': (lambda: (store.save_harmony_user('u', 'n', 'h'), store.save_totp_secret('u', S)),
                      lambda: {'totp_secret': store.get_totp_secret('u')}),
    'k8s_clusters': (lambda: store.save_k8s_cluster({'id': 'k', 'cluster_id': 'c', 'name': 'n', 'api_url': 'x',
                                                     'token': S, 'kubeconfig': S}),
                     lambda: store.get_k8s_cluster('k')),
    'pfsense_connections': (lambda: store.save_pfsense_connection('v', {'password': S}),
                            lambda: store.get_pfsense_connection('v')),
    'wireguard_servers': (lambda: store.save_wg_server({'id': 'w', 'cluster_id': 'c', 'node': 'n',
                                                        'ssh_password': S, 'private_key': S}),
                          lambda: store.get_wg_server('c', 'n')),
    'wireguard_peers': (lambda: store.save_wg_peer({'id': 'p', 'server_id': 'w', 'private_key': S,
                                                    'preshared_key': S}),
                        lambda: store.list_wg_peers('w')[0]),
    'zammad_config': (lambda: store.save_zammad_config({'token': S}), store.get_zammad_config),
    'kb_config': (lambda: store.save_kb_config({'claude_api_key': S}), store.get_kb_config),
    'oidc_config': (lambda: store.save_oidc_config({'client_secret': S}), store.get_oidc_config),
    'smtp_config': (lambda: store.save_smtp_config({'password': S}), store.get_smtp_config),
    'notification_channels': (lambda: store.save_notification_channel({'id': 'n', 'type': 't', 'config': S}),
                              lambda: store.get_notification_channel('n')),
    'alert_rules': (lambda: store.save_alert_rule({'id': 'r', 'name': 'n', 'cluster_id': 'c', 'metric': 'cpu',
                                                   'threshold': 1, 'webhook_url': S}),
                    lambda: store.load_alert_rules('c')[0]),
    'event_webhooks': (lambda: store.save_event_webhook({'id': 'e', 'name': 'n', 'url': S, 'events': ''}),
                       lambda: store.get_event_webhook('e')),
    'plugin_registry': (lambda: store.save_plugin_settings('p', {'cle': S}),
                        lambda: {'settings_json': store.get_plugin_settings('p').get('cle')}),
}


@pytest.fixture(autouse=True)
def base(monkeypatch, tmp_path):
    for name in ('HARMONY_DEV', 'HARMONY_OLD_SECRET_KEY'):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv('HARMONY_SECRET_KEY', KEY)
    previous = store._db_path
    store.init(str(tmp_path))
    yield tmp_path / 'harmony.db'
    store._db_path = previous


def raw(base):
    """Contenu des colonnes protégées, sans passer par Harmony."""
    with sqlite3.connect(base) as c:
        return [v for table, columns in crypto.SEALED_COLUMNS.items() for column in columns
                for v, in c.execute(f'SELECT {column} FROM {table}')]


def write_all():
    for write, _ in CASES.values():
        write()


def assert_all_readable():
    for table, (_, read) in CASES.items():
        row = read()
        assert {c: row[c] for c in crypto.SEALED_COLUMNS[table]} == \
               dict.fromkeys(crypto.SEALED_COLUMNS[table], S), table


def put_in_clear(base):
    with sqlite3.connect(base) as c:
        for table, columns in crypto.SEALED_COLUMNS.items():
            value = '{"cle": "%s"}' % S if table == 'plugin_registry' else S
            for column in columns:
                c.execute(f'UPDATE {table} SET {column}=?', (value,))


def test_every_protected_table_is_tested():
    assert set(CASES) == set(crypto.SEALED_COLUMNS)


def test_secrets_are_readable_by_harmony_only(base):
    write_all()
    assert S.encode() not in base.read_bytes()
    assert all(v.startswith(crypto.SEALED) for v in raw(base))
    assert_all_readable()


def test_lists_give_readable_values():
    write_all()
    assert store.load_k8s_clusters()[0]['token'] == store.load_k8s_clusters('c')[0]['kubeconfig'] == S
    assert store.load_notification_channels()[0]['config'] == S
    assert store.load_event_webhooks()[0]['url'] == S
    assert store.load_alert_rules()[0]['webhook_url'] == S
    assert store.get_plugin_state('p')['settings'] == {'cle': S}


def test_existing_databases_are_encrypted_at_startup(base):
    write_all()
    put_in_clear(base)
    assert S.encode() in base.read_bytes()
    store.init(str(base.parent))
    assert S.encode() not in base.read_bytes()
    assert_all_readable()
    before = raw(base)
    store.init(str(base.parent))
    assert raw(base) == before  # une seule fois


def test_key_rotation(base, monkeypatch):
    write_all()
    monkeypatch.setenv('HARMONY_SECRET_KEY', OTHER_KEY)
    monkeypatch.setenv('HARMONY_OLD_SECRET_KEY', KEY)
    store.init(str(base.parent))
    monkeypatch.delenv('HARMONY_OLD_SECRET_KEY')
    store.init(str(base.parent))
    assert_all_readable()


def test_lost_key_stops_and_writes_nothing(base, monkeypatch):
    write_all()
    with sqlite3.connect(base) as c:  # un secret encore en clair ne doit pas être touché non plus
        c.execute('UPDATE smtp_config SET password=?', (S,))
    before = raw(base)
    monkeypatch.setenv('HARMONY_SECRET_KEY', OTHER_KEY)
    with pytest.raises(settings.ConfigError, match='zammad_config.token'):
        store.init(str(base.parent))
    assert raw(base) == before


def test_empty_stays_empty(base):
    store.save_smtp_config({})
    store.save_harmony_user('u', 'n', 'h')
    assert store.get_smtp_config()['password'] == ''
    assert store.get_totp_secret('u') is None
    assert set(raw(base)) == {'', None}


def test_no_new_secret_column_is_left_in_clear(base):
    """Une colonne au nom évocateur doit être chiffrée, ou justifiée ici."""
    known = {('harmony_users', 'password_hash'), ('access_keys', 'secret_hash'),
             ('clusters', 'credentials'), ('credentials', 'secret'),
             ('harmony_sessions', 'token')}  # une empreinte
    with sqlite3.connect(base) as c:
        tables = [t for t, in c.execute("SELECT name FROM sqlite_master WHERE type='table'")]
        found = {(t, col[1]) for t in tables for col in c.execute(f'PRAGMA table_info({t})')
                 if re.search(r'pass|secret|token|private_key|api_key$|preshared|kubeconfig|webhook_url|credentials', col[1])}
    assert found - known <= {(t, col) for t, cols in crypto.SEALED_COLUMNS.items() for col in cols}


# ── Sessions ─────────────────────────────────────────────────────────────────

FUTURE = '2099-01-01T00:00:00+00:00'


def stored_tokens(base):
    with sqlite3.connect(base) as c:
        return [t for t, in c.execute('SELECT token FROM harmony_sessions')]


def test_stolen_database_opens_no_session(base):
    store.save_harmony_session('jeton-secret', 'u', FUTURE)
    assert store.get_harmony_session('jeton-secret')['user_id'] == 'u'
    assert b'jeton-secret' not in base.read_bytes()
    stolen, = stored_tokens(base)
    assert store.get_harmony_session(stolen) is None
    store.delete_harmony_session('jeton-secret')
    assert stored_tokens(base) == []


def test_old_clear_tokens_are_wiped_once(base):
    with sqlite3.connect(base) as c:
        c.execute('PRAGMA user_version = 1')
        c.execute("INSERT INTO harmony_sessions (token, user_id, expires_at) VALUES ('ancien-jeton', 'u', ?)", (FUTURE,))
    store.init(str(base.parent))
    assert stored_tokens(base) == [] and b'ancien-jeton' not in base.read_bytes()
    store.save_harmony_session('neuf', 'u', FUTURE)
    store.init(str(base.parent))
    assert store.get_harmony_session('neuf')  # un redémarrage ne déconnecte personne


def test_expired_sessions_do_not_pile_up(base):
    store.save_harmony_session('vieux', 'u', '2020-01-01T00:00:00+00:00')
    store.save_harmony_session('neuf', 'u', FUTURE)
    assert len(stored_tokens(base)) == 1 and store.get_harmony_session('neuf')
