# -*- coding: utf-8 -*-
"""Vérification des sauvegardes : rien d'inventé, et jamais « OK » sans certitude."""

import subprocess

import pytest

from harmony import db
from harmony.api import backup_verify as bv
from harmony.proxmox import manager as mgr

ZST = 'nas:backup/vzdump-qemu-100-2026_12_01.vma.zst'
RAW = 'nas:backup/vzdump-qemu-101-2026_12_01.vma'
PBS_OK, PBS_BAD, PBS_NEW = ('pbs:backup/vm/100/a', 'pbs:backup/vm/100/b', 'pbs:backup/vm/100/c')


class FakeProxmox:
    """Deux nœuds, un stockage partagé et un serveur PBS."""

    def __init__(self):
        self.broken, self.size = set(), 1000

    def get_type(self):
        return 'proxmox'

    def nodes(self):
        return [{'node': 'n1'}, {'node': 'n2'}]

    def get(self, path, params=None):
        for part in self.broken:
            if part in path:
                raise RuntimeError('panne')
        if path == '/cluster/resources':
            return [{'vmid': 100, 'name': 'db'}]
        if path.endswith('/storage'):
            return [{'storage': 'nas', 'type': 'nfs', 'shared': 1, 'active': 1},
                    {'storage': 'pbs', 'type': 'pbs', 'shared': 1, 'active': 1},
                    {'storage': 'off', 'type': 'dir', 'active': 0}]
        if '/nas/' in path:
            return [{'volid': ZST, 'vmid': 100, 'size': self.size, 'ctime': 2},
                    {'volid': RAW, 'vmid': 101, 'size': 5, 'ctime': 1}]
        if '/pbs/' in path:
            return [{'volid': PBS_OK, 'vmid': 100, 'verification': {'state': 'ok'}},
                    {'volid': PBS_BAD, 'vmid': 100, 'verification': {'state': 'failed'}},
                    {'volid': PBS_NEW, 'vmid': 100}]
        raise AssertionError(path)


@pytest.fixture()
def pve(client, monkeypatch):
    db.save_cluster('cv', 'Prod', 'h', 8006, 'password', {}, False)
    fake = FakeProxmox()
    mgr.register('cv', fake)
    monkeypatch.setattr(bv, '_running', set())
    yield fake
    mgr.unregister('cv')
    db.delete_cluster('cv')
    with db.store._conn() as c:
        c.execute('DELETE FROM backup_verifications')


def results(client):
    data = client.get('/api/backup-verify/results').get_json()
    return {b['volid']: b for b in data['backups']}, data['errors']


def ssh(monkeypatch, answer):
    """Remplace SSH ; `answer` est la sortie du contrôle, ou une erreur à lever."""
    def run(cluster, command, node=None, timeout=8):
        if isinstance(answer, Exception):
            raise answer
        return ('' if command == 'true' else answer), ''
    monkeypatch.setattr(bv, 'ssh_exec', run)


@pytest.fixture()
def now(monkeypatch):
    """Exécute le contrôle tout de suite, sans fil séparé."""
    monkeypatch.setattr(bv, '_submit', lambda cid, b: bv._run_one(cid, b) or True)


# ── Inventaire ──────────────────────────────────────────────────────────────

def test_nothing_is_invented_without_cluster(client):
    assert client.get('/api/backup-verify/results').get_json() == {'backups': [], 'errors': []}


def test_lists_real_backups_once(client, pve):
    found, errors = results(client)
    assert set(found) == {ZST, RAW, PBS_OK, PBS_BAD, PBS_NEW} and errors == []
    assert found[ZST]['status'] == 'unverified' and found[ZST]['vm_name'] == 'db'
    assert len(client.get('/api/backup-verify/results').get_json()['backups']) == 5


def test_pbs_results_are_reported(client, pve):
    found, _ = results(client)
    assert [found[v]['status'] for v in (PBS_OK, PBS_BAD, PBS_NEW)] == ['ok', 'corrupt', 'unverified']


def test_failures_are_visible(client, pve):
    pve.broken.add('/pbs/')
    found, errors = results(client)
    assert ZST in found and errors and errors[0]['cluster'] == 'Prod'
    pve.broken.add('/cluster/resources')
    found, errors = results(client)
    assert not found and errors
    mgr.unregister('cv')
    assert results(client)[1] == [{'cluster': 'Prod', 'message': 'Cluster non connecté'}]


# ── Contrôle ────────────────────────────────────────────────────────────────

@pytest.mark.parametrize('answer,status', [
    ('harmony-exit:0\n', 'ok'),
    ('bad checksum\nharmony-exit:1\n', 'corrupt'),
    ('harmony-exit:90\n', 'failed'), ('harmony-exit:91\n', 'failed'),
    ('harmony-exit:124\n', 'failed'), ('harmony-exit:127\n', 'failed'),
    ('harmony-exit:137\n', 'failed'), ('', 'failed'),
    ('harmony-exit:0 puis autre chose', 'failed'),
    (OSError('injoignable'), 'failed'),
])
def test_verdict(client, pve, now, monkeypatch, answer, status):
    ssh(monkeypatch, answer)
    r = client.post('/api/backup-verify/verify', json={'cluster_id': 'cv', 'volid': ZST})
    assert r.status_code == 202
    assert results(client)[0][ZST]['status'] == status


def test_verdict_expires_if_archive_changes(client, pve, now, monkeypatch):
    ssh(monkeypatch, 'harmony-exit:0')
    client.post('/api/backup-verify/verify', json={'cluster_id': 'cv', 'volid': ZST})
    pve.size = 2000
    assert results(client)[0][ZST]['status'] == 'unverified'


@pytest.mark.parametrize('volid,code', [
    ('nas:backup/x.zst; rm -rf /', 404), ('', 404), (RAW, 400), (PBS_NEW, 400)])
def test_refuses_what_it_cannot_check(client, pve, monkeypatch, volid, code):
    monkeypatch.setattr(bv, 'ssh_exec', lambda *a, **k: pytest.fail('SSH utilisé'))
    r = client.post('/api/backup-verify/verify', json={'cluster_id': 'cv', 'volid': volid})
    assert r.status_code == code


def test_unknown_cluster(client):
    assert client.post('/api/backup-verify/verify',
                       json={'cluster_id': 'x', 'volid': ZST}).status_code == 404


def test_not_started_twice(client, pve):
    bv._running.add(('cv', ZST))
    assert results(client)[0][ZST]['status'] == 'running'
    assert client.post('/api/backup-verify/verify',
                       json={'cluster_id': 'cv', 'volid': ZST}).status_code == 409


def test_background_worker(client, pve, monkeypatch):
    ssh(monkeypatch, 'harmony-exit:0')
    client.post('/api/backup-verify/verify', json={'cluster_id': 'cv', 'volid': ZST})
    import time
    for _ in range(100):
        if results(client)[0][ZST]['status'] == 'ok':
            return
        time.sleep(0.02)
    pytest.fail('contrôle jamais terminé')


def test_real_shell_command(tmp_path):
    """La commande tourne vraiment : archive saine, abîmée, absente, nom piégé."""
    import gzip
    import os
    bin_ = tmp_path / 'bin'
    bin_.mkdir()
    # Remplace les outils du nœud Proxmox absents d'ici
    for name, body in {'pvesm': '[ -n "$2" ] && echo "$2"', 'timeout': 'shift; exec "$@"',
                       'nice': 'shift 2; exec "$@"', 'ionice': 'shift; exec "$@"'}.items():
        f = bin_ / name
        f.write_text(f'#!/bin/sh\n{body}\n')
        f.chmod(0o755)
    env = {**os.environ, 'PATH': f'{bin_}:{os.environ["PATH"]}'}

    def verdict(path):
        out = subprocess.run(['sh', '-c', bv._command(str(path))], env=env,
                             capture_output=True, text=True).stdout
        return bv._interpret(out)[0]

    good = tmp_path / 'bonne.gz'
    good.write_bytes(gzip.compress(os.urandom(50_000)))
    data = bytearray(good.read_bytes())
    data[25_000] ^= 0xFF
    bad = tmp_path / 'abimee.gz'
    bad.write_bytes(data)
    cut = tmp_path / 'coupee.gz'
    cut.write_bytes(good.read_bytes()[:20_000])
    assert verdict(good) == 'ok'
    assert verdict(bad) == 'corrupt'
    assert verdict(cut) == 'corrupt'
    assert verdict(tmp_path / 'absente.gz') == 'failed'
    trap = tmp_path / "x'; touch PIEGE; '.gz"
    trap.write_bytes(good.read_bytes())
    assert verdict(trap) == 'ok'
    assert not os.path.exists('PIEGE')


def test_viewer_cannot_start_a_check():
    from harmony.auth.roles import is_allowed
    assert is_allowed('viewer', 'backup_verify.list_results', 'GET')
    assert not is_allowed('viewer', 'backup_verify.verify_backup', 'POST')
