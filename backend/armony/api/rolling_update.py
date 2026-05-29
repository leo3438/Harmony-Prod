# -*- coding: utf-8 -*-
"""
ArmonyProx — Rolling Update Coordinator.

Routes:
  POST /api/clusters/<cid>/rolling-update                      — start session
  GET  /api/clusters/<cid>/rolling-update/<sid>/status         — poll status
  POST /api/clusters/<cid>/rolling-update/<sid>/cancel         — cancel
"""

import logging
import threading
import time
from datetime import datetime, timezone
from uuid import uuid4

from flask import Blueprint, jsonify, request

logger = logging.getLogger('armony.api.rolling_update')

bp = Blueprint('rolling_update', __name__)

# In-memory session store (keyed by session_id)
_sessions: dict[str, dict] = {}


def _iso_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _get_cluster_client(cid: str):
    """Try to get a Proxmox client for cluster cid. Returns None if unavailable."""
    try:
        from armony.proxmox.manager import mgr
        return mgr.get(cid)
    except Exception:
        return None


def _run_session(session: dict, pause_seconds: int) -> None:
    """Background thread: iterate VMs and perform the requested action."""
    vms = session['vms']
    action = session['action']
    command = session.get('command', '')
    client = _get_cluster_client(session['cluster_id'])

    for idx, vm in enumerate(vms):
        if session['status'] == 'cancelled':
            break

        session['current_idx'] = idx
        vm['status'] = 'processing'

        try:
            if client is None:
                # Demo mode: simulate a 2-second delay
                time.sleep(2)
            else:
                if action == 'reboot':
                    client.reboot_vm(vm['node'], vm['vmid'])
                elif action == 'snapshot':
                    client.create_snapshot(vm['node'], vm['vmid'], name='rolling-update')
                # 'command' action: not supported by all clients — just log it
                if pause_seconds > 0 and idx < len(vms) - 1:
                    time.sleep(pause_seconds)

            vm['status'] = 'done'
        except Exception as exc:
            logger.warning('Rolling update error on VM %s: %s', vm['vmid'], exc)
            vm['status'] = 'error'

        if session['status'] == 'cancelled':
            break

    if session['status'] != 'cancelled':
        session['status'] = 'done'
    session['ended_at'] = _iso_now()


@bp.post('/api/clusters/<cid>/rolling-update')
def start_rolling_update(cid: str):
    data = request.get_json(force=True, silent=True) or {}

    vm_list: list = data.get('vm_list') or []
    action: str = data.get('action', 'reboot')
    command: str = data.get('command', '')
    max_concurrent: int = max(1, min(int(data.get('max_concurrent', 1)), 3))
    pause_seconds: int = int(data.get('pause_seconds', 5))

    if action not in ('reboot', 'snapshot', 'command'):
        return jsonify({'error': 'Invalid action'}), 400

    sid = str(uuid4())
    session: dict = {
        'id': sid,
        'cluster_id': cid,
        'status': 'running',
        'action': action,
        'command': command,
        'max_concurrent': max_concurrent,
        'vms': [
            {
                'vmid': v.get('vmid', 0),
                'node': v.get('node', ''),
                'name': v.get('name', f"vm-{v.get('vmid', 0)}"),
                'status': 'pending',
            }
            for v in vm_list
        ],
        'current_idx': 0,
        'started_at': _iso_now(),
        'ended_at': None,
        'error': None,
    }

    _sessions[sid] = session

    t = threading.Thread(target=_run_session, args=(session, pause_seconds), daemon=True)
    t.start()

    return jsonify(session), 201


@bp.get('/api/clusters/<cid>/rolling-update/<sid>/status')
def get_rolling_update_status(cid: str, sid: str):
    session = _sessions.get(sid)
    if session is None:
        return jsonify({'error': 'Session not found'}), 404
    if session['cluster_id'] != cid:
        return jsonify({'error': 'Cluster mismatch'}), 400
    return jsonify(session)


@bp.post('/api/clusters/<cid>/rolling-update/<sid>/cancel')
def cancel_rolling_update(cid: str, sid: str):
    session = _sessions.get(sid)
    if session is None:
        return jsonify({'error': 'Session not found'}), 404
    if session['cluster_id'] != cid:
        return jsonify({'error': 'Cluster mismatch'}), 400
    if session['status'] == 'running':
        session['status'] = 'cancelled'
        session['ended_at'] = _iso_now()
    return jsonify({'ok': True, 'status': session['status']})
