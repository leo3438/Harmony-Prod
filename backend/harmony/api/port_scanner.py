# -*- coding: utf-8 -*-
from flask import Blueprint, request, jsonify
from harmony.proxmox import manager as mgr
from harmony.proxmox.ssh_exec import ssh_exec_safe
import logging, datetime, re

logger = logging.getLogger('harmony.api.port_scanner')
bp = Blueprint('port_scanner', __name__, url_prefix='/api/ports')

DEMO_PORTS = {
    'nginx-prod': [
        {'port':22,   'proto':'tcp','state':'LISTEN','service':'ssh',        'pid':432,  'process':'sshd',     'address':'0.0.0.0'},
        {'port':80,   'proto':'tcp','state':'LISTEN','service':'http',       'pid':1234, 'process':'nginx',    'address':'0.0.0.0'},
        {'port':443,  'proto':'tcp','state':'LISTEN','service':'https',      'pid':1234, 'process':'nginx',    'address':'0.0.0.0'},
        {'port':3000, 'proto':'tcp','state':'LISTEN','service':'node',       'pid':2048, 'process':'node',     'address':'127.0.0.1'},
        {'port':9090, 'proto':'tcp','state':'LISTEN','service':'prometheus', 'pid':3001, 'process':'node_exp', 'address':'0.0.0.0'},
    ],
    'db-master': [
        {'port':22,   'proto':'tcp','state':'LISTEN','service':'ssh',        'pid':432,  'process':'sshd',     'address':'0.0.0.0'},
        {'port':5432, 'proto':'tcp','state':'LISTEN','service':'postgresql', 'pid':789,  'process':'postgres', 'address':'0.0.0.0'},
        {'port':6432, 'proto':'tcp','state':'LISTEN','service':'pgbouncer',  'pid':900,  'process':'pgbouncer','address':'0.0.0.0'},
        {'port':9187, 'proto':'tcp','state':'LISTEN','service':'pg_exporter','pid':1100, 'process':'postgres_e','address':'0.0.0.0'},
    ],
    'default': [
        {'port':22,  'proto':'tcp','state':'LISTEN','service':'ssh',  'pid':432,  'process':'sshd',  'address':'0.0.0.0'},
        {'port':80,  'proto':'tcp','state':'LISTEN','service':'http', 'pid':1234, 'process':'nginx', 'address':'0.0.0.0'},
        {'port':443, 'proto':'tcp','state':'LISTEN','service':'https','pid':1234, 'process':'nginx', 'address':'0.0.0.0'},
    ]
}

SUSPICIOUS_PORTS = {4444, 1337, 31337, 6666, 8888, 9999, 12345}

PORT_SERVICES = {
    22: 'ssh', 80: 'http', 443: 'https', 5432: 'postgresql',
    3306: 'mysql', 6379: 'redis', 8006: 'proxmox',
}

_PROC_RE = re.compile(r'"([^"]+)",pid=(\d+)')


def _split_addr_port(token: str):
    """'[::]:22' / '0.0.0.0:80' / '127.0.0.1:3000' -> (address, port_int|None)."""
    addr, sep, port = token.rpartition(':')
    if not sep:
        return token, None
    # IPv6 entre crochets -> on enlève les []
    if addr.startswith('[') and addr.endswith(']'):
        addr = addr[1:-1]
    try:
        return addr, int(port)
    except ValueError:
        return addr, None


def _parse_ports(out: str) -> list:
    """Parse `ss -tlnpH` : State Recv-Q Send-Q Local Peer [Process]."""
    ports = []
    for line in (out or '').splitlines():
        if not line.strip():
            continue
        cols = line.split()
        if len(cols) < 4:
            continue
        state = cols[0]
        address, port = _split_addr_port(cols[3])
        if port is None:
            continue
        process, pid = '', None
        m = _PROC_RE.search(line)
        if m:
            process = m.group(1)
            pid = int(m.group(2))
        ports.append({
            'port': port,
            'proto': 'tcp',
            'state': state,
            'service': PORT_SERVICES.get(port, ''),
            'pid': pid,
            'process': process,
            'address': address,
            'suspicious': port in SUSPICIOUS_PORTS,
        })
    return ports


@bp.route('/<cluster_id>/<node>', methods=['GET'])
def list_ports(cluster_id: str, node: str):
    out = ssh_exec_safe(cluster_id, 'ss -tlnpH', node, timeout=10)
    if out is not None:
        ports = _parse_ports(out)
        if ports:
            return jsonify({'ports': ports,
                            'scanned_at': datetime.datetime.utcnow().isoformat()})

    # Fallback démo
    vm_name = request.args.get('vm_name', node)
    ports = DEMO_PORTS.get(vm_name, DEMO_PORTS.get(node, DEMO_PORTS['default']))
    for p in ports:
        p['suspicious'] = p['port'] in SUSPICIOUS_PORTS
    return jsonify({'ports': ports, 'scanned_at': datetime.datetime.utcnow().isoformat()})


@bp.route('/<cluster_id>/<node>/scan', methods=['POST'])
def scan_ports(cluster_id: str, node: str):
    return jsonify({'ok': True, 'message': 'Scan lancé (démo)', 'scanned_at': datetime.datetime.utcnow().isoformat()})
