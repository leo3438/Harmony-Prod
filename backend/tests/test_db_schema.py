"""Création de la base à partir de schema.sql, et refus des bases d'autres versions."""

import re
import sqlite3

import pytest

from harmony.db import store


@pytest.fixture(autouse=True)
def keep_path():
    previous = store._db_path
    yield
    store._db_path = previous


def _pragma(path, name):
    with sqlite3.connect(path) as c:
        return c.execute(f'PRAGMA {name}').fetchone()[0]


def _tables(path):
    with sqlite3.connect(path) as c:
        return {r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")}


def test_empty_folder_gets_the_whole_schema(tmp_path):
    store.init(str(tmp_path))
    path = tmp_path / 'harmony.db'
    assert {'clusters', 'harmony_users', 'harmony_sessions', 'audit_log', 'dr_plans'} <= _tables(path)
    assert _pragma(path, 'application_id') == store.APPLICATION_ID
    assert _pragma(path, 'user_version') == store.SCHEMA_VERSION


def test_restart_keeps_the_data(tmp_path):
    store.init(str(tmp_path))
    store.save_harmony_user('1', 'admin', 'hash', 'admin')
    store.init(str(tmp_path))
    assert store.get_harmony_user('1')['username'] == 'admin'


@pytest.mark.parametrize('version', [0, 1, 2])
def test_database_from_an_older_harmony_is_refused(tmp_path, version):
    path = tmp_path / 'harmony.db'
    with sqlite3.connect(path) as c:
        c.execute('CREATE TABLE clusters (id TEXT PRIMARY KEY)')
        c.execute(f'PRAGMA user_version = {version}')
    with pytest.raises(store.OldDatabase, match='dossier de données vide'):
        store.init(str(tmp_path))
    assert _tables(path) == {'clusters'}  # rien n'est modifié


def test_database_from_a_newer_harmony_is_refused(tmp_path):
    store.init(str(tmp_path))
    with sqlite3.connect(tmp_path / 'harmony.db') as c:
        c.execute(f'PRAGMA user_version = {store.SCHEMA_VERSION + 1}')
    with pytest.raises(store.OldDatabase):
        store.init(str(tmp_path))


def test_migrations_run_once_in_order(tmp_path, monkeypatch):
    store.init(str(tmp_path))
    path = tmp_path / 'harmony.db'
    with sqlite3.connect(path) as c:  # base restée à la version 1
        c.execute('PRAGMA user_version = 1')
    monkeypatch.setattr(store, 'MIGRATIONS', ['CREATE TABLE essai (a TEXT);',
                                               'ALTER TABLE essai ADD COLUMN b TEXT;'])
    monkeypatch.setattr(store, 'SCHEMA_VERSION', 3)
    store.init(str(tmp_path))
    store.init(str(tmp_path))
    assert _pragma(path, 'user_version') == 3
    with sqlite3.connect(path) as c:
        assert [r[1] for r in c.execute('PRAGMA table_info(essai)')] == ['a', 'b']


def _columns(path, table):
    with sqlite3.connect(path) as c:
        return [r[1] for r in c.execute(f'PRAGMA table_info({table})')]


# Colonnes ajoutées depuis la version 1, par table
ADDED = {
    'alert_rules': ['duration_minutes', 'channel_ids', 'target', 'vmid'],
    'alert_events': ['vmid', 'vm_name'],
}
# Table retirée depuis la version 1 (règles d'alerte des machines, reprises dans alert_rules)
OLD_RULES = """
CREATE TABLE alert_rules_cfg (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, metric TEXT NOT NULL, operator TEXT NOT NULL,
    threshold REAL NOT NULL, scope TEXT NOT NULL, target TEXT DEFAULT '', cluster_id TEXT DEFAULT '',
    enabled INTEGER DEFAULT 1, created_at TEXT DEFAULT (datetime('now'))
);"""


def _version_1(schema: str) -> str:
    """Le schéma actuel ramené à la version 1."""
    out, table = [], None
    for line in schema.splitlines():
        if line.startswith('CREATE TABLE '):
            table = line.split()[2]
        if table in ADDED and line.split() and line.split()[0] in ADDED[table]:
            continue
        out.append(line)
    v1 = re.sub(r',(\s*--[^\n]*)?\n\);', r'\1\n);', '\n'.join(out))
    return v1 + OLD_RULES


def _old_base(path, rules=()):
    path.mkdir()
    with sqlite3.connect(path / 'harmony.db') as c:
        c.executescript(_version_1(store.SCHEMA.read_text(encoding='utf-8')))
        c.executemany('INSERT INTO alert_rules_cfg (id, name, metric, operator, threshold, scope, target, '
                      'cluster_id, enabled) VALUES (?,?,?,?,?,?,?,?,?)', rules)
        c.execute(f'PRAGMA application_id = {store.APPLICATION_ID}')
        c.execute('PRAGMA user_version = 1')
    return path / 'harmony.db'


def test_real_migrations_give_the_same_tables_as_a_new_base(tmp_path):
    """Une base de la version 1, migrée, doit être identique à une base neuve."""
    new, old = tmp_path / 'neuve', tmp_path / 'ancienne'
    store.init(str(new))
    path = _old_base(old)
    assert 'channel_ids' not in _columns(path, 'alert_rules')
    store.init(str(old))
    assert _pragma(path, 'user_version') == store.SCHEMA_VERSION
    assert _tables(path) == _tables(new / 'harmony.db')
    for table in _tables(new / 'harmony.db'):
        assert _columns(path, table) == _columns(new / 'harmony.db', table), table


def test_machine_rules_become_alert_rules(tmp_path):
    """Les anciennes règles de machines sont reprises quand elles ont un équivalent."""
    _old_base(tmp_path / 'b', [
        ('r1', 'CPU web', 'cpu', 'gt', 90, 'vm', '101', 'c1', 1),
        ('r2', 'Mémoire pve1', 'memory', 'gt', 80, 'node', 'pve1', 'c1', 0),
        ('r3', 'Tout le cluster', 'cpu', 'gt', 95, 'cluster', '', 'c1', 1),
        ('r4', 'Sous le seuil', 'cpu', 'lt', 5, 'vm', '101', 'c1', 1),
        ('r5', 'Disque', 'disk', 'gt', 90, 'vm', '101', 'c1', 1),
        ('r6', 'Sans cluster', 'cpu', 'gt', 90, 'vm', '101', '', 1),
    ])
    store.init(str(tmp_path / 'b'))
    rules = {r['id']: r for r in store.load_alert_rules()}
    assert sorted(rules) == ['r1', 'r2', 'r3']
    assert {k: rules['r1'][k] for k in ('target', 'node', 'vmid', 'metric', 'threshold', 'enabled')} == \
        {'target': 'vm', 'node': None, 'vmid': '101', 'metric': 'cpu', 'threshold': 90, 'enabled': 1}
    assert (rules['r2']['node'], rules['r2']['vmid'], rules['r2']['metric'], rules['r2']['enabled']) == \
        ('pve1', None, 'mem', 0)
    assert (rules['r3']['target'], rules['r3']['node'], rules['r3']['vmid']) == ('vm', None, None)
