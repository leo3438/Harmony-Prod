"""Création de la base à partir de schema.sql, et refus des bases d'autres versions."""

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


def test_real_migrations_give_the_same_tables_as_a_new_base(tmp_path):
    """Une base de la version 1, migrée, doit être identique à une base neuve."""
    new, old = tmp_path / 'neuve', tmp_path / 'ancienne'
    store.init(str(new))
    # Version 1 : le schéma actuel sans les colonnes ajoutées depuis
    v1 = store.SCHEMA.read_text(encoding='utf-8')
    v1 = v1.replace("created_at   TEXT DEFAULT (datetime('now')),\n    duration_minutes", "created_at   TEXT DEFAULT (datetime('now'))\n    -- duration_minutes")
    v1 = v1.replace("    channel_ids  TEXT NOT NULL DEFAULT '[]'", "    -- channel_ids")
    old.mkdir()
    with sqlite3.connect(old / 'harmony.db') as c:
        c.executescript(v1)
        c.execute(f'PRAGMA application_id = {store.APPLICATION_ID}')
        c.execute('PRAGMA user_version = 1')
    assert 'channel_ids' not in _columns(old / 'harmony.db', 'alert_rules')
    store.init(str(old))
    assert _pragma(old / 'harmony.db', 'user_version') == store.SCHEMA_VERSION
    for table in _tables(new / 'harmony.db'):
        assert _columns(old / 'harmony.db', table) == _columns(new / 'harmony.db', table), table
