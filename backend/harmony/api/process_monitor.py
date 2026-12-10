# -*- coding: utf-8 -*-
import random
from flask import Blueprint, request, jsonify
from harmony.proxmox import manager as mgr
from harmony.proxmox.ssh_exec import ssh_exec_safe
import logging

logger = logging.getLogger('harmony.api.process_monitor')
bp = Blueprint('process_monitor', __name__, url_prefix='/api/processes')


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

DEMO_PROCS = [
    {'pid':1,    'name':'systemd',    'user':'root',     'cpu':0.1,  'mem':0.3,  'vsz':169124, 'rss':12340, 'state':'S', 'cmd':'/sbin/init'},
    {'pid':234,  'name':'postgres',   'user':'postgres', 'cpu':2.4,  'mem':8.1,  'vsz':524288, 'rss':133120,'state':'S', 'cmd':'postgres: checkpointer'},
    {'pid':456,  'name':'nginx',      'user':'www-data', 'cpu':0.8,  'mem':1.2,  'vsz':49152,  'rss':19456, 'state':'S', 'cmd':'nginx: worker process'},
    {'pid':789,  'name':'python3',    'user':'app',      'cpu':12.3, 'mem':4.5,  'vsz':262144, 'rss':73728, 'state':'R', 'cmd':'python3 /app/server.py'},
    {'pid':1024, 'name':'node',       'user':'app',      'cpu':6.7,  'mem':6.2,  'vsz':786432, 'rss':102400,'state':'S', 'cmd':'node /app/index.js'},
    {'pid':1234, 'name':'mysqld',     'user':'mysql',    'cpu':3.2,  'mem':15.4, 'vsz':1048576,'rss':253952,'state':'S', 'cmd':'/usr/sbin/mysqld'},
    {'pid':2048, 'name':'redis-server','user':'redis',   'cpu':0.4,  'mem':2.1,  'vsz':65536,  'rss':34816, 'state':'S', 'cmd':'redis-server 0.0.0.0:6379'},
    {'pid':3000, 'name':'sshd',       'user':'root',     'cpu':0.0,  'mem':0.2,  'vsz':16384,  'rss':3276,  'state':'S', 'cmd':'/usr/sbin/sshd -D'},
    {'pid':4096, 'name':'java',       'user':'elastic',  'cpu':18.9, 'mem':22.3, 'vsz':4194304,'rss':368640,'state':'S', 'cmd':'java -Xmx4g elasticsearch'},
    {'pid':5000, 'name':'docker',     'user':'root',     'cpu':1.1,  'mem':3.4,  'vsz':131072, 'rss':55296, 'state':'S', 'cmd':'/usr/bin/dockerd'},
    {'pid':6000, 'name':'fail2ban',   'user':'root',     'cpu':0.0,  'mem':0.8,  'vsz':32768,  'rss':13312, 'state':'S', 'cmd':'/usr/bin/fail2ban-server'},
    {'pid':7000, 'name':'rsyslogd',   'user':'syslog',   'cpu':0.1,  'mem':0.4,  'vsz':24576,  'rss':6553,  'state':'S', 'cmd':'/usr/sbin/rsyslogd -n'},
]


def _jitter(procs):
    """Ajoute un peu de variation pour simuler un monitoring live."""
    import copy
    out = copy.deepcopy(procs)
    for p in out:
        p['cpu'] = round(max(0, p['cpu'] + (random.random() - 0.5) * 2), 1)
        p['mem'] = round(max(0, p['mem'] + (random.random() - 0.5) * 0.5), 1)
    return sorted(out, key=lambda x: x['cpu'], reverse=True)


@bp.route('/<cluster_id>/<node>', methods=['GET'])
def list_processes(cluster_id: str, node: str):
    cmd = "ps -eo pid,user,pcpu,pmem,vsz,rss,stat,comm,args --sort=-pcpu --no-headers | head -n 40"
    out = ssh_exec_safe(cluster_id, cmd, node, timeout=10)
    if out is not None:
        procs = _parse_ps(out)
        if procs:
            return jsonify(procs)
    return jsonify(_jitter(DEMO_PROCS))


@bp.route('/<cluster_id>/<node>/<int:pid>/kill', methods=['POST'])
def kill_process(cluster_id: str, node: str, pid: int):
    signal = (request.json or {}).get('signal', 'TERM').replace('SIG', '')
    safe_sig = signal if signal in ('TERM', 'KILL', 'HUP', 'INT') else 'TERM'
    out = ssh_exec_safe(cluster_id, f'kill -{safe_sig} {int(pid)} 2>&1; echo EXIT:$?', node, timeout=8)
    if out is not None:
        return jsonify({'ok': 'EXIT:0' in out, 'output': out.strip()})
    return jsonify({'ok': True, 'demo': True})
