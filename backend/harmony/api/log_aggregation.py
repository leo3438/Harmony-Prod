# -*- coding: utf-8 -*-
import random, datetime
from flask import Blueprint, request, jsonify
from harmony.proxmox import manager as mgr
from harmony.proxmox.ssh_exec import ssh_exec_safe
import logging

logger = logging.getLogger('harmony.api.log_aggregation')
bp = Blueprint('log_aggregation', __name__, url_prefix='/api/logs')

VMS = ['nginx-prod', 'db-master', 'api-gateway', 'mail-relay', 'monitoring']
LEVELS = ['info', 'info', 'info', 'info', 'warn', 'warn', 'error', 'debug']
MESSAGES = [
    'Service started successfully',
    'Connection accepted from 10.0.0.5',
    'Configuration reloaded',
    'Health check passed',
    'Disk usage at 78%',
    'Memory pressure detected',
    'Failed login attempt from 192.168.1.100',
    'Backup completed in 12.3s',
    'SSL certificate expires in 28 days',
    'Kernel update available: 6.1.0-28',
    'Cron job executed: /etc/cron.daily/logrotate',
    'SSH session opened for user deploy',
    'Firewall rule triggered: DROP INPUT from 10.0.99.1',
    'systemd: nginx.service: main process exited with code=exited',
    'OOM killer invoked for process mysqld (pid 12345)',
]


def _generate_demo_logs(n=200):
    now = datetime.datetime.utcnow()
    logs = []
    for i in range(n):
        ts = now - datetime.timedelta(seconds=i * 3)
        vm = random.choice(VMS)
        level = random.choice(LEVELS)
        msg = random.choice(MESSAGES)
        logs.append({
            'timestamp': ts.isoformat(),
            'level': level,
            'message': msg,
            'source': vm,
            'vm_name': vm,
            'vmid': VMS.index(vm) + 100,
            'cluster_id': 'pve-prod',
        })
    return logs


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
    try:
        client = mgr.get(cluster_id) if cluster_id else None
        if not client:
            return jsonify(_generate_demo_logs(min(lines, 300)))
        raw_nodes = client.get('/nodes') or []
        # Bug #4 : ne JAMAIS interroger un nœud offline
        online_nodes = [n for n in raw_nodes if n.get('status') == 'online']
        results = []
        denom = max(1, len(online_nodes))
        per_node = max(20, min(lines, 300) // denom)
        for n in online_nodes[:3]:
            node_name = n.get('node', '')
            # Priorité : journalctl via SSH (rapide + format ISO). Fallback API syslog PVE.
            out = ssh_exec_safe(
                cluster_id,
                f'journalctl -n {per_node} --no-pager -o short-iso 2>/dev/null',
                node_name, timeout=10,
            )
            if out:
                for line in out.splitlines():
                    if line.strip():
                        results.append(_parse_journal_line(line, node_name, cluster_id))
                continue
            # Fallback : API syslog PVE ({n, t})
            try:
                node_logs = client.get(f'/nodes/{node_name}/syslog', params={'limit': per_node}) or []
                for entry in node_logs:
                    results.append(_parse_syslog_entry(entry.get('t', ''), node_name, cluster_id))
            except Exception:
                pass
        return jsonify(results if results else _generate_demo_logs(min(lines, 300)))
    except Exception as exc:
        logger.warning(f'log_aggregation fallback: {exc}')
        return jsonify(_generate_demo_logs(min(lines, 300)))
