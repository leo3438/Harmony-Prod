# -*- coding: utf-8 -*-
from flask import Blueprint, request, jsonify
from harmony.proxmox.ssh_exec import ssh_exec, ssh_read
from harmony.api.errors import report_errors
import logging

logger = logging.getLogger('harmony.api.process_monitor')
bp = Blueprint('process_monitor', __name__, url_prefix='/api/processes')
report_errors(bp)


def _parse_ps(out: str) -> list:
    procs = []
    for line in (out or '').splitlines():
        parts = line.split(None, 8)
        if len(parts) < 8:
            continue
        try:
            pid = int(parts[0])
        except ValueError:
            continue
        procs.append({
            'pid': pid,
            'user': parts[1],
            'cpu': float(parts[2].replace(',', '.')),
            'mem': float(parts[3].replace(',', '.')),
            'vsz': int(parts[4]) if parts[4].isdigit() else 0,
            'rss': int(parts[5]) if parts[5].isdigit() else 0,
            'state': parts[6][:1],
            'name': parts[7],
            'cmd': parts[8] if len(parts) > 8 else parts[7],
        })
    return procs

@bp.route('/<cluster_id>/<node>', methods=['GET'])
def list_processes(cluster_id: str, node: str):
    cmd = "ps -eo pid,user,pcpu,pmem,vsz,rss,stat,comm,args --sort=-pcpu --no-headers | head -n 40"
    return jsonify(_parse_ps(ssh_read(cluster_id, cmd, node, timeout=10)))


@bp.route('/<cluster_id>/<node>/<int:pid>/kill', methods=['POST'])
def kill_process(cluster_id: str, node: str, pid: int):
    signal = (request.get_json(silent=True) or {}).get('signal', 'TERM').replace('SIG', '')
    safe_sig = signal if signal in ('TERM', 'KILL', 'HUP', 'INT') else 'TERM'
    out, _ = ssh_exec(cluster_id, f'kill -{safe_sig} {int(pid)} 2>&1; echo EXIT:$?', node, timeout=8)
    output, _, code = out.rpartition('EXIT:')
    if code.strip() != '0':
        return jsonify({'error': output.strip() or 'Échec de kill'}), 502
    return jsonify({'ok': True})
