# -*- coding: utf-8 -*-
"""
Harmony — mise à jour en chaîne : une action sur plusieurs VM, par petits groupes.

GET  /api/clusters/<cid>/rolling-update               dernière session du cluster
POST /api/clusters/<cid>/rolling-update               en lance une
GET  /api/clusters/<cid>/rolling-update/<sid>/status  son état
POST /api/clusters/<cid>/rolling-update/<sid>/cancel  s'arrête après les VM en cours

Session : running, cancelling, puis done, failed ou cancelled.
VM : pending, processing, puis done, error ou skipped.

La première erreur arrête la chaîne : ne pas casser toutes les VM l'une après
l'autre. Les sessions vivent en mémoire et se perdent si Harmony redémarre.
"""

import logging
import re
import shlex
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from uuid import uuid4

from flask import Blueprint, jsonify, request

from harmony.proxmox import manager as mgr
from harmony.proxmox.ssh_exec import ssh_exec

logger = logging.getLogger('harmony.api.rolling_update')
bp = Blueprint('rolling_update', __name__)

ACTIONS = ('reboot', 'snapshot', 'command')
POLL = 2
TASK_MAX, BOOT_MAX, COMMAND_MAX = 30 * 60, 5 * 60, 60 * 60
OUTPUT_MAX = 2000

_sessions: dict = {}   # cluster -> dernière session
_stops: dict = {}      # session -> demande d'arrêt
_lock = threading.Lock()


class Skipped(Exception):
    """VM laissée de côté, sans que ce soit une erreur."""


def _iso_now() -> str:
    return datetime.now(timezone.utc).isoformat()


# ── Actions ─────────────────────────────────────────────────────────────────

def _wait(check, timeout: int, what: str):
    """Rappelle check() jusqu'à un résultat. Tolère quelques erreurs de suite."""
    deadline, failures = time.monotonic() + timeout, 0
    while True:
        try:
            result = check()
            failures = 0
        except Exception:
            failures += 1
            if failures >= 5:
                raise
            result = None
        if result is not None:
            return result
        if time.monotonic() > deadline:
            raise RuntimeError(f'{what} : délai dépassé')
        time.sleep(POLL)


def _wait_task(client, node: str, upid: str):
    def check():
        st = client.task_status(node, upid)
        return (st.get('exitstatus') or 'inconnu') if st.get('status') == 'stopped' else None

    if not upid:
        raise RuntimeError("Proxmox n'a pas lancé la tâche")
    result = _wait(check, TASK_MAX, 'Tâche Proxmox')
    if result != 'OK' and not result.startswith('WARNINGS'):
        raise RuntimeError(result)


def _reboot(client, vm: dict, _session) -> str:
    started = time.monotonic()
    _wait_task(client, vm['node'], client.vm_action(vm['node'], vm['type'], vm['vmid'], 'reboot'))
    status = client.qemu_status if vm['type'] == 'qemu' else client.lxc_status

    def restarted():
        st = status(vm['node'], vm['vmid'])
        # Une durée de marche plus longue que l'attente : c'est encore l'ancien démarrage
        fresh = st.get('uptime', 0) <= time.monotonic() - started
        return True if st.get('status') == 'running' and fresh else None

    _wait(restarted, BOOT_MAX, 'Redémarrage')
    return 'Redémarrée'


def _snapshot(client, vm: dict, _session) -> str:
    name = f'rolling-{datetime.now():%Y%m%d-%H%M%S}'
    _wait_task(client, vm['node'],
               client.vm_snapshot_create(vm['node'], vm['type'], vm['vmid'], name))
    return f'Snapshot {name}'


def _command(client, vm: dict, session: dict) -> str:
    run = _run_in_vm if vm['type'] == 'qemu' else _run_in_container
    code, output = run(client, vm, session)
    output = output.strip()[-OUTPUT_MAX:]
    if code != 0:
        raise RuntimeError(f'Code {code}. {output}'.strip())
    return output


def _run_in_vm(client, vm: dict, session: dict):
    """Par l'agent invité QEMU, qui doit être installé dans la VM."""
    base = f"/nodes/{vm['node']}/qemu/{vm['vmid']}/agent"
    pid = client.post(f'{base}/exec', {'command': ['/bin/sh', '-c', session['command']]})['pid']

    def check():
        st = client.get(f'{base}/exec-status', {'pid': pid})
        return st if st.get('exited') else None

    st = _wait(check, COMMAND_MAX, 'Commande')
    return st.get('exitcode', -1), st.get('out-data', '') + st.get('err-data', '')


def _run_in_container(_client, vm: dict, session: dict):
    """Par SSH sur le nœud."""
    cid, node = session['cluster_id'], vm['node']
    # D'abord une commande brève : un nœud injoignable est signalé tout de suite
    ssh_exec(cid, 'true', node, timeout=15)
    out, _ = ssh_exec(
        cid, f"pct exec {int(vm['vmid'])} -- sh -c {shlex.quote(session['command'])} 2>&1; "
             'echo "harmony-exit:$?"', node, timeout=COMMAND_MAX)
    m = re.search(r'harmony-exit:(\d+)\s*$', out)
    return (int(m.group(1)), out[:m.start()]) if m else (-1, out)


_RUN = {'reboot': _reboot, 'snapshot': _snapshot, 'command': _command}


# ── Déroulement ─────────────────────────────────────────────────────────────

def _process(client, vm: dict, session: dict):
    vm['status'] = 'processing'
    try:
        # Relire : la VM a pu changer de nœud ou s'arrêter depuis le lancement
        current = next((v for v in client.vms() if v['vmid'] == vm['vmid']), None)
        if current is None:
            raise RuntimeError('VM introuvable')
        vm.update(node=current['node'], type=current['type'])
        if session['action'] != 'snapshot' and current['status'] != 'running':
            raise Skipped('VM arrêtée')
        vm['message'] = _RUN[session['action']](client, vm, session)
        vm['status'] = 'done'
    except Skipped as e:
        vm.update(status='skipped', message=str(e))
    except Exception as e:
        logger.warning('[rolling_update] VM %s : %s', vm['vmid'], e)
        vm.update(status='error', message=str(e))


def _run_session(session: dict, client, pause: int, stop: threading.Event):
    vms, size = session['vms'], session['max_concurrent']
    with ThreadPoolExecutor(max_workers=size) as pool:
        for i in range(0, len(vms), size):
            batch = vms[i:i + size]
            list(pool.map(lambda vm: _process(client, vm, session), batch))
            if any(vm['status'] == 'error' for vm in batch):
                break
            if i + size < len(vms) and stop.wait(pause):
                break

    left = [vm for vm in vms if vm['status'] == 'pending']
    for vm in left:
        vm.update(status='skipped', message='Non traitée')
    failed = any(vm['status'] == 'error' for vm in vms)
    session['ended_at'] = _iso_now()
    session['status'] = 'failed' if failed else 'cancelled' if left else 'done'
    _stops.pop(session['id'], None)


# ── Routes ──────────────────────────────────────────────────────────────────

def _int(value, default: int, low: int, high: int) -> int:
    try:
        return max(low, min(int(value), high))
    except (TypeError, ValueError):
        return default


@bp.get('/api/clusters/<cid>/rolling-update')
def get_last_session(cid: str):
    return jsonify(_sessions.get(cid))


@bp.post('/api/clusters/<cid>/rolling-update')
def start_rolling_update(cid: str):
    data = request.get_json(silent=True) or {}
    action, command = data.get('action'), str(data.get('command') or '').strip()
    if action not in ACTIONS:
        return jsonify({'error': 'Action inconnue'}), 400
    if action == 'command' and not command:
        return jsonify({'error': 'Commande vide'}), 400
    client = mgr.get(cid)
    if client is None:
        return jsonify({'error': 'Cluster non connecté'}), 404
    if client.get_type() != 'proxmox':
        return jsonify({'error': 'Possible uniquement sur Proxmox'}), 400
    try:
        known = {v['vmid']: v for v in client.vms()}
    except Exception as e:
        return jsonify({'error': str(e)}), 502
    # Nom, nœud et type viennent de Proxmox, pas du navigateur
    wanted = dict.fromkeys(v.get('vmid') for v in data.get('vm_list') or [] if isinstance(v, dict))
    missing = [str(v) for v in wanted if v not in known]
    if not wanted or missing:
        return jsonify({'error': f"VM introuvable : {', '.join(missing)}" if missing
                        else 'Aucune VM choisie'}), 400

    session = {
        'id': str(uuid4()), 'cluster_id': cid, 'status': 'running',
        'action': action, 'command': command,
        'max_concurrent': _int(data.get('max_concurrent'), 1, 1, 3),
        'vms': [{**{k: known[v][k] for k in ('vmid', 'node', 'name', 'type')},
                 'status': 'pending', 'message': ''} for v in wanted],
        'started_at': _iso_now(), 'ended_at': None,
    }
    stop = threading.Event()
    with _lock:
        if (_sessions.get(cid) or {}).get('ended_at', '') is None:
            return jsonify({'error': 'Une mise à jour est déjà en cours sur ce cluster'}), 409
        _sessions[cid] = session
        _stops[session['id']] = stop
    threading.Thread(target=_run_session, daemon=True, name='rolling-update',
                     args=(session, client, _int(data.get('pause_seconds'), 5, 0, 3600), stop)).start()
    return jsonify(session), 201


def _find(cid: str, sid: str):
    session = _sessions.get(cid)
    return session if session and session['id'] == sid else None


@bp.get('/api/clusters/<cid>/rolling-update/<sid>/status')
def get_rolling_update_status(cid: str, sid: str):
    session = _find(cid, sid)
    return jsonify(session) if session else (jsonify({'error': 'Session introuvable'}), 404)


@bp.post('/api/clusters/<cid>/rolling-update/<sid>/cancel')
def cancel_rolling_update(cid: str, sid: str):
    session = _find(cid, sid)
    if session is None:
        return jsonify({'error': 'Session introuvable'}), 404
    stop = _stops.get(sid)
    if stop and session['status'] == 'running':
        session['status'] = 'cancelling'
        stop.set()
    return jsonify(session)
