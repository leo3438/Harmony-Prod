# -*- coding: utf-8 -*-
import datetime
from flask import Blueprint, request, jsonify
from harmony.proxmox import manager as mgr
from harmony.api.errors import message, report_errors
from harmony.proxmox.ssh_exec import ssh_read
import logging

logger = logging.getLogger('harmony.api.log_aggregation')
bp = Blueprint('log_aggregation', __name__, url_prefix='/api/logs')
report_errors(bp)

_ERR_KW = ('error', 'fail', 'critical', 'fatal', 'segfault', 'denied', 'refused')
_WARN_KW = ('warn', 'warning', 'deprecat', 'timeout')


def _level_of(text: str) -> str:
    low = text.lower()
    if any(w in low for w in _ERR_KW):
        return 'error'
    if any(w in low for w in _WARN_KW):
        return 'warn'
    return 'info'


def _parse_journal_line(line: str, node: str, cluster_id: str) -> dict:
    """journalctl -o short-iso : '2026-06-02T17:05:40+0200 host tag[pid]: message'."""
    parts = line.split(None, 2)
    if len(parts) >= 3 and 'T' in parts[0]:
        ts = parts[0]
        # parts[2] = "tag[pid]: message" → on garde tel quel comme message
        message = parts[2]
    else:
        ts, message = datetime.datetime.utcnow().isoformat(), line
    return {
        'timestamp': ts,
        'level': _level_of(message),
        'message': message,
        'source': node,
        'vm_name': node,
        'vmid': 0,
        'cluster_id': cluster_id,
    }


def _parse_syslog_entry(raw: str, node: str, cluster_id: str) -> dict:
    """Décompose une ligne syslog brute PVE ('Mon JJ HH:MM:SS host tag: message')."""
    raw = (raw or '').strip()
    ts, message = '', raw
    parts = raw.split(None, 3)
    if len(parts) >= 4 and len(parts[0]) == 3 and ':' in parts[2]:
        ts = f'{parts[0]} {parts[1]} {parts[2]}'
        # parts[3] = "host tag: message" → on retire le hostname
        after_host = parts[3].split(None, 1)
        message = after_host[1] if len(after_host) > 1 else parts[3]
    low = raw.lower()
    level = ('error' if any(w in low for w in _ERR_KW)
             else 'warn' if any(w in low for w in _WARN_KW)
             else 'info')
    return {
        'timestamp': ts or datetime.datetime.utcnow().isoformat(),
        'level': level,
        'message': message,
        'source': node,
        'vm_name': node,
        'vmid': 0,
        'cluster_id': cluster_id,
    }


@bp.route('/aggregate', methods=['GET'])
def aggregate_logs():
    cluster_id = request.args.get('cluster_id', '')
    lines = int(request.args.get('lines', 200))
    client = mgr.require(cluster_id)
    nodes = [n.get('node', '') for n in client.nodes() if n.get('status') == 'online']
    per_node = max(20, min(lines, 300) // max(1, len(nodes)))

    results, errors = [], []
    for node in nodes:
        try:
            try:
                out = ssh_read(cluster_id, f'journalctl -n {per_node} --no-pager -o short-iso',
                               node, timeout=10)
                results += [_parse_journal_line(line, node, cluster_id)
                            for line in out.splitlines() if line.strip()]
            except Exception:
                # Sans SSH : le journal que donne l'API de Proxmox
                entries = client.get(f'/nodes/{node}/syslog', params={'limit': per_node}) or []
                results += [_parse_syslog_entry(e.get('t', ''), node, cluster_id) for e in entries]
        except Exception as exc:
            errors.append(_parse_journal_line(f'Journal illisible : {message(exc)}', node, cluster_id)
                          | {'level': 'error'})
    if errors and not results:
        raise RuntimeError(' ; '.join(f"{e['source']} : {e['message']}" for e in errors))
    return jsonify(results + errors)
