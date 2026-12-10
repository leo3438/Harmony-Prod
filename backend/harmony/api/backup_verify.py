# -*- coding: utf-8 -*-
"""
Harmony — vérification des sauvegardes.

GET  /api/backup-verify/results   sauvegardes présentes sur les clusters, et leur état
POST /api/backup-verify/verify    {cluster_id, volid} : lance le contrôle d'une sauvegarde

Le contrôle relit l'archive en entier sur le nœud Proxmox, par SSH, et vérifie
les sommes que le format de compression y a placées. Il ne remplace pas un essai
de restauration. Proxmox Backup Server fait ses propres contrôles : on reprend
leur résultat.

États : unverified, running, ok, corrupt, failed (contrôle impossible : on ne sait pas).
"""

import logging
import queue
import re
import shlex
import threading
import time
from datetime import datetime, timezone

from flask import Blueprint, jsonify, request

from harmony import db
from harmony.proxmox import manager as mgr
from harmony.proxmox.ssh_exec import ssh_exec

logger = logging.getLogger('harmony.api.backup_verify')
bp = Blueprint('backup_verify', __name__, url_prefix='/api/backup-verify')

# Commande de contrôle selon l'extension de l'archive
CHECKERS = {'.zst': 'zstd -tq', '.gz': 'gzip -t', '.tgz': 'gzip -t', '.lzo': 'lzop -t'}
MAX_SECONDS = 6 * 3600
EXIT_NO_PATH, EXIT_UNREADABLE = 90, 91

# Un seul contrôle à la fois : il lit l'archive entière et charge le stockage
_queue: queue.Queue = queue.Queue()
_running: set = set()
_lock = threading.Lock()
_worker = None


# ── Inventaire ──────────────────────────────────────────────────────────────

def _checker(volid: str):
    return next((cmd for ext, cmd in CHECKERS.items() if volid.endswith(ext)), None)


def list_backups(client):
    """(sauvegardes, erreurs) d'un cluster. Un stockage en panne n'arrête pas les autres."""
    names = {vm.get('vmid'): vm.get('name', '')
             for vm in client.get('/cluster/resources', {'type': 'vm'}) or []}
    backups, errors, seen = [], [], set()
    for node in (n['node'] for n in client.nodes()):
        try:
            storages = client.get(f'/nodes/{node}/storage', {'content': 'backup'}) or []
        except Exception as e:
            errors.append(f'{node} : {e}')
            continue
        for st in storages:
            # Un stockage partagé apparaît sur chaque nœud : ne le lire qu'une fois
            key = st['storage'] if st.get('shared') else (node, st['storage'])
            if key in seen or not st.get('active') or not st.get('enabled', 1):
                continue
            try:
                items = client.get(f'/nodes/{node}/storage/{st["storage"]}/content',
                                   {'content': 'backup'}) or []
            except Exception as e:
                errors.append(f'{node}/{st["storage"]} : {e}')
                continue
            seen.add(key)
            backups += [_describe(i, node, st, names) for i in items]
    return backups, errors


def _vm_type(item: dict):
    """qemu, lxc, ou None si l'archive ne permet pas de le savoir."""
    if item.get('subtype') in ('qemu', 'lxc'):
        return item['subtype']
    m = re.search(r'vzdump-(qemu|lxc)-|:backup/(vm|ct)/', item['volid'])
    return m and (m.group(1) or {'vm': 'qemu', 'ct': 'lxc'}[m.group(2)])


def _describe(item: dict, node: str, storage: dict, names: dict) -> dict:
    volid, vmid = item['volid'], item.get('vmid')
    is_pbs = storage.get('type') == 'pbs'
    status, message = 'unverified', ''
    if is_pbs:
        state = (item.get('verification') or {}).get('state')
        status = {'ok': 'ok', 'failed': 'corrupt'}.get(state, 'unverified')
        message = 'Contrôle fait par Proxmox Backup Server' if state else \
                  'À contrôler depuis Proxmox Backup Server'
    elif not _checker(volid):
        message = 'Archive non compressée : aucune somme à contrôler'
    return {
        'node': node, 'shared': bool(storage.get('shared')), 'vm_type': _vm_type(item),
        'volid': volid, 'vmid': vmid, 'vm_name': names.get(vmid, ''),
        'size_bytes': item.get('size', 0),
        'created_at': datetime.fromtimestamp(item.get('ctime', 0), timezone.utc).isoformat(),
        'status': status, 'message': message, 'verified_at': None, 'duration_s': None,
        'verifiable': not is_pbs and bool(_checker(volid)),
    }


# ── Contrôle ────────────────────────────────────────────────────────────────

def _command(volid: str) -> str:
    return (f'( f=$(pvesm path {shlex.quote(volid)}) || exit {EXIT_NO_PATH}; '
            f'[ -r "$f" ] || exit {EXIT_UNREADABLE}; '
            f'timeout {MAX_SECONDS} nice -n 19 ionice -c3 {_checker(volid)} "$f" ) 2>&1; '
            'echo "harmony-exit:$?"')


def _interpret(output: str):
    """(état, message). Ne conclut à une archive saine ou corrompue que si c'est certain."""
    m = re.search(r'harmony-exit:(\d+)\s*$', output)
    if not m:
        return 'failed', 'Contrôle interrompu'
    code, detail = int(m.group(1)), output[:m.start()].strip()[-300:]
    if code == 0:
        return 'ok', 'Archive relue en entier, sommes de contrôle valides'
    if code == 1:
        return 'corrupt', detail or 'Archive illisible'
    reasons = {
        EXIT_NO_PATH: 'Sauvegarde introuvable sur le nœud',
        EXIT_UNREADABLE: 'Fichier illisible sur le nœud',
        124: f'Contrôle abandonné après {MAX_SECONDS // 3600} h',
        127: 'Outil de contrôle absent du nœud',
    }
    return 'failed', reasons.get(code, detail or f'Échec du contrôle (code {code})')


def _check(cluster_id: str, node: str, volid: str):
    try:
        # D'abord une commande brève : un nœud injoignable est signalé tout de suite
        ssh_exec(cluster_id, 'true', node, timeout=15)
        out, _ = ssh_exec(cluster_id, _command(volid), node, timeout=MAX_SECONDS + 60)
        return _interpret(out)
    except Exception as e:
        return 'failed', f'Connexion SSH au nœud impossible : {e}'


def _work():
    while True:
        cluster_id, backup = _queue.get()
        _run_one(cluster_id, backup)


def _run_one(cluster_id: str, backup: dict):
    started = time.monotonic()
    try:
        status, message = _check(cluster_id, backup['node'], backup['volid'])
        db.save_backup_verification(
            cluster_id, backup['volid'], status, message, backup['size_bytes'],
            datetime.now(timezone.utc).isoformat(), round(time.monotonic() - started))
    except Exception:
        logger.exception('[backup_verify] contrôle de %s', backup['volid'])
    finally:
        with _lock:
            _running.discard((cluster_id, backup['volid']))


def _submit(cluster_id: str, backup: dict) -> bool:
    """Met un contrôle en file. False s'il y est déjà."""
    global _worker
    with _lock:
        if (cluster_id, backup['volid']) in _running:
            return False
        _running.add((cluster_id, backup['volid']))
        if _worker is None:
            _worker = threading.Thread(target=_work, daemon=True, name='backup-verify')
            _worker.start()
    _queue.put((cluster_id, backup))
    return True


# ── Routes ──────────────────────────────────────────────────────────────────

def _is_proxmox(client) -> bool:
    return client.get_type() == 'proxmox'


@bp.route('/results', methods=['GET'])
def list_results():
    backups, errors = [], []
    for cluster in db.load_all_clusters():
        cid, name = cluster['id'], cluster['name']
        client = mgr.get(cid)
        if client is None:
            errors.append({'cluster': name, 'message': 'Cluster non connecté'})
            continue
        if not _is_proxmox(client):
            continue
        try:
            found, failures = list_backups(client)
        except Exception as e:
            errors.append({'cluster': name, 'message': str(e)})
            continue
        errors += [{'cluster': name, 'message': f} for f in failures]
        known = db.load_backup_verifications(cid)
        for b in found:
            past = known.get(b['volid'])
            # Taille différente : ce n'est plus l'archive qui avait été contrôlée
            if b['verifiable'] and past and past['size_bytes'] == b['size_bytes']:
                b.update({k: past[k] for k in ('status', 'message', 'verified_at', 'duration_s')})
            if (cid, b['volid']) in _running:
                b['status'] = 'running'
            backups.append({**b, 'cluster_id': cid, 'cluster_name': name})
    backups.sort(key=lambda b: b['created_at'], reverse=True)
    return jsonify({'backups': backups, 'errors': errors})


@bp.route('/verify', methods=['POST'])
def verify_backup():
    body = request.get_json(silent=True) or {}
    cluster_id, volid = body.get('cluster_id', ''), body.get('volid', '')
    client = mgr.get(cluster_id)
    if client is None or not _is_proxmox(client):
        return jsonify({'error': 'Cluster non connecté'}), 404
    try:
        found, _ = list_backups(client)
    except Exception as e:
        return jsonify({'error': str(e)}), 502
    # N'agir que sur une sauvegarde réellement présente, jamais sur un nom fourni
    backup = next((b for b in found if b['volid'] == volid), None)
    if backup is None:
        return jsonify({'error': 'Sauvegarde introuvable'}), 404
    if not backup['verifiable']:
        return jsonify({'error': backup['message']}), 400
    if not _submit(cluster_id, backup):
        return jsonify({'error': 'Contrôle déjà en cours'}), 409
    return jsonify({'status': 'running'}), 202
