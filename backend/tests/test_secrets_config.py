# -*- coding: utf-8 -*-
"""Refus des secrets par défaut, et rechiffrement des identifiants existants."""

import base64
import hashlib
import json
import sqlite3

import pytest
from cryptography.fernet import Fernet
from werkzeug.security import generate_password_hash

from harmony import crypto, settings
from harmony.db import store

KEY = 'a' * 64
OTHER_KEY = 'b' * 64
PASSWORD = 'un-mot-de-passe-long'
CREDS = {'password': 'S3CRET'}


@pytest.fixture(autouse=True)
def env(monkeypatch):
    for name in ('HARMONY_DEV', 'HARMONY_OLD_SECRET_KEY', 'HARMONY_ADMIN_PASSWORD'):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv('HARMONY_SECRET_KEY', KEY)
    previous = store._db_path
    yield monkeypatch
    store._db_path = previous


# ── Clé ──────────────────────────────────────────────────────────────────────

@pytest.mark.parametrize('key', [
    None, '', 'local-dev', 'a' * 31, 'change-me-in-production',
    'change-me-in-production-use-openssl-rand-hex-32', settings.DEV_KEY,
])
def test_unsafe_key_is_refused(env, key):
    env.delenv('HARMONY_SECRET_KEY') if key is None else env.setenv('HARMONY_SECRET_KEY', key)
    with pytest.raises(settings.ConfigError, match='HARMONY_SECRET_KEY'):
        settings.secret_key()


def test_safe_key_is_accepted():
    assert settings.secret_key() == KEY


@pytest.mark.parametrize('flag', ['true', 'TRUE', '1'])
def test_dev_mode_accepts_missing_key(env, flag):
    env.delenv('HARMONY_SECRET_KEY')
    env.setenv('HARMONY_DEV', flag)
    assert settings.secret_key() == settings.DEV_KEY


@pytest.mark.parametrize('flag', ['', 'false', '0', 'non'])
def test_dev_mode_must_be_explicit(env, flag):
    env.delenv('HARMONY_SECRET_KEY')
    env.setenv('HARMONY_DEV', flag)
    with pytest.raises(settings.ConfigError):
        settings.secret_key()


# ── Démarrage complet ────────────────────────────────────────────────────────

@pytest.fixture()
def start(env, tmp_path):
    """Lance la vraie factory sur une base neuve, sans ses threads."""
    from harmony import availability
    from harmony.alerts import evaluator
    from harmony.migration import executor
    from harmony.reports import scheduler as reports
    from harmony.scheduler import runner
    from harmony.app import create_app
    env.delenv('HARMONY_AUTH_ENABLED', raising=False)
    env.setenv('HARMONY_DATA_DIR', str(tmp_path))
    for module in (availability, evaluator, executor, reports, runner):
        env.setattr(module, 'start', lambda: None)
    return create_app


def test_start_refuses_default_key_before_touching_data(env, start, tmp_path):
    env.setenv('HARMONY_SECRET_KEY', 'change-me-in-production')
    with pytest.raises(settings.ConfigError):
        start()
    assert not (tmp_path / 'harmony.db').exists()


@pytest.mark.parametrize('password', [None, '', 'harmony', 'admin', 'changeme', 'court'])
def test_start_refuses_weak_first_admin(env, start, password):
    if password is not None:
        env.setenv('HARMONY_ADMIN_PASSWORD', password)
    with pytest.raises(settings.ConfigError, match='HARMONY_ADMIN_PASSWORD'):
        start()
    assert store.load_harmony_users() == []


def test_start_creates_admin_with_good_password(env, start):
    env.setenv('HARMONY_ADMIN_PASSWORD', PASSWORD)
    start()
    assert [u['username'] for u in store.load_harmony_users()] == ['admin']


def test_password_variable_is_not_needed_afterwards(env, start):
    env.setenv('HARMONY_ADMIN_PASSWORD', PASSWORD)
    start()
    env.delenv('HARMONY_ADMIN_PASSWORD')
    start()


def test_start_refuses_existing_admin_with_default_password(start, tmp_path):
    store.init(str(tmp_path))
    store.save_harmony_user('1', 'admin', generate_password_hash('armony'), 'admin')
    with pytest.raises(settings.ConfigError, match='set-password admin'):
        start()


def test_dev_mode_starts_with_defaults(env, start):
    env.delenv('HARMONY_SECRET_KEY')
    env.setenv('HARMONY_DEV', 'true')
    start()
    start()


# ── Rechiffrement ────────────────────────────────────────────────────────────

def _truncated(secret):
    return Fernet(base64.urlsafe_b64encode(secret.encode()[:32].ljust(32, b'\x00')))


def _hashed(secret):
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(secret.encode()).digest()))


# Reproduit l'ancien code, pour ne pas dépendre de celui qu'on teste
OLD_DEFAULT = base64.urlsafe_b64encode(
    hashlib.sha256(b'armony-dev-key-not-for-production').digest()).decode()


def _fill(tmp_path, cluster_fernet, cred_fernet):
    store.init(str(tmp_path))
    with sqlite3.connect(tmp_path / 'harmony.db') as c:
        c.execute("INSERT INTO clusters (id, name, host, auth_type, credentials)"
                  " VALUES ('c1', 'pve', 'h', 'password', ?)",
                  (cluster_fernet.encrypt(json.dumps(CREDS).encode()).decode(),))
        c.execute("INSERT INTO credentials (id, name, type, secret, created_at)"
                  " VALUES ('k1', 'cle', 'ssh', ?, '')",
                  (cred_fernet.encrypt(b'S3CRET').decode(),))


def _blobs(tmp_path):
    with sqlite3.connect(tmp_path / 'harmony.db') as c:
        return [c.execute('SELECT credentials FROM clusters').fetchone()[0],
                c.execute('SELECT secret FROM credentials').fetchone()[0]]


def _assert_readable():
    assert store.get_cluster('c1')['credentials'] == CREDS
    assert store.get_credential('k1')['secret'] == 'S3CRET'


@pytest.mark.parametrize('cluster_key,cred_key', [
    (OLD_DEFAULT, 'armony-default-key-change-me-please'),   # aucune clé définie
    (OLD_DEFAULT, 'change-me-in-production'),               # Docker par défaut
    ('change-me-in-production-use-openssl-rand-hex-32',) * 2,  # .env.example copié
    (KEY, KEY),                                             # bonne clé, ancien format
])
def test_old_databases_are_migrated(tmp_path, cluster_key, cred_key):
    _fill(tmp_path, _truncated(cluster_key), _hashed(cred_key))
    old = _blobs(tmp_path)
    store.init(str(tmp_path))
    _assert_readable()
    assert _blobs(tmp_path)[0] != old[0]
    # L'ancienne valeur, lisible avec une clé publique, a disparu du fichier
    assert old[0].encode() not in (tmp_path / 'harmony.db').read_bytes()
    for blob in _blobs(tmp_path):
        assert _hashed(KEY).decrypt(blob.encode())


def test_migration_runs_once(tmp_path):
    _fill(tmp_path, _truncated(OLD_DEFAULT), _hashed(settings.DEV_KEY))
    store.init(str(tmp_path))
    blobs = _blobs(tmp_path)
    store.init(str(tmp_path))
    assert _blobs(tmp_path) == blobs


def test_key_rotation(env, tmp_path):
    _fill(tmp_path, _hashed(KEY), _hashed(KEY))
    env.setenv('HARMONY_SECRET_KEY', OTHER_KEY)
    env.setenv('HARMONY_OLD_SECRET_KEY', KEY)
    store.init(str(tmp_path))
    _assert_readable()
    env.delenv('HARMONY_OLD_SECRET_KEY')
    store.init(str(tmp_path))
    _assert_readable()


def test_wrong_key_stops_without_writing(env, tmp_path):
    # Une ligne migrable et une illisible : rien ne doit être modifié
    _fill(tmp_path, _truncated(OLD_DEFAULT), _hashed(OTHER_KEY))
    before = _blobs(tmp_path)
    with pytest.raises(settings.ConfigError, match='cle'):
        store.init(str(tmp_path))
    assert _blobs(tmp_path) == before


def test_error_message_does_not_reveal_keys(env, tmp_path):
    _fill(tmp_path, _hashed(OTHER_KEY), _hashed(OTHER_KEY))
    env.setenv('HARMONY_OLD_SECRET_KEY', 'c' * 64)
    with pytest.raises(settings.ConfigError) as e:
        store.init(str(tmp_path))
    assert KEY not in str(e.value) and 'c' * 64 not in str(e.value)


def test_dev_database_can_move_to_production(env, tmp_path):
    env.delenv('HARMONY_SECRET_KEY')
    env.setenv('HARMONY_DEV', 'true')
    _fill(tmp_path, _hashed(settings.DEV_KEY), _hashed(settings.DEV_KEY))
    env.delenv('HARMONY_DEV')
    env.setenv('HARMONY_SECRET_KEY', KEY)
    store.init(str(tmp_path))
    _assert_readable()


# ── manage.py ────────────────────────────────────────────────────────────────

def test_generate_key_is_accepted(env, capsys):
    import manage
    manage.main(['generate-key'])
    env.setenv('HARMONY_SECRET_KEY', capsys.readouterr().out.strip())
    settings.secret_key()


@pytest.fixture()
def admin_db(env, tmp_path):
    env.setenv('HARMONY_DATA_DIR', str(tmp_path))
    store.init(str(tmp_path))
    store.save_harmony_user('1', 'admin', generate_password_hash('armony'), 'admin')
    store.save_harmony_session('jeton', '1', '2099-01-01T00:00:00+00:00')


def _type(env, *answers):
    import manage
    answers = iter(answers)
    env.setattr(manage.getpass, 'getpass', lambda _: next(answers))
    manage.main(['set-password', 'admin'])


def test_set_password(env, admin_db):
    from werkzeug.security import check_password_hash
    _type(env, PASSWORD, PASSWORD)
    user = store.get_harmony_user('1')
    assert check_password_hash(user['password_hash'], PASSWORD)
    assert store.get_harmony_session('jeton') is None
    settings.check_admin_passwords([user])


@pytest.mark.parametrize('answers', [('court',), ('changeme',), (PASSWORD, 'autre')])
def test_set_password_refuses(env, admin_db, answers):
    before = store.get_harmony_user('1')
    with pytest.raises(SystemExit):
        _type(env, *answers)
    assert store.get_harmony_user('1') == before


def test_disable_2fa(env, admin_db, capsys):
    import manage
    store.save_harmony_user('2', 'autre', 'x', 'viewer')
    store.save_harmony_session('jeton-autre', '2', '2099-01-01T00:00:00+00:00')
    for uid in ('1', '2'):
        store.save_totp_secret(uid, 'JBSWY3DPEHPK3PXP')
    manage.main(['disable-2fa', 'admin'])
    assert '2FA coupée' in capsys.readouterr().out
    assert store.get_totp_secret('1') is None and store.get_harmony_session('jeton') is None
    assert store.get_totp_secret('2') and store.get_harmony_session('jeton-autre')
    manage.main(['disable-2fa', 'admin'])
    assert "n'est pas active" in capsys.readouterr().out


@pytest.mark.parametrize('args', [['disable-2fa', 'inconnu'], ['disable-2fa'], ['rien']])
def test_bad_command(env, admin_db, args):
    import manage
    with pytest.raises(SystemExit) as e:
        manage.main(args)
    assert e.value.code not in (0, None)
