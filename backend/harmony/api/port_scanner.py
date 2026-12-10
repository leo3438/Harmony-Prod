# -*- coding: utf-8 -*-
from flask import Blueprint, jsonify
from harmony.proxmox.ssh_exec import ssh_read
from harmony.api.errors import report_errors
import logging, datetime, re

logger = logging.getLogger('harmony.api.port_scanner')
bp = Blueprint('port_scanner', __name__, url_prefix='/api/ports')
report_errors(bp)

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
    ports = _parse_ports(ssh_read(cluster_id, 'ss -tlnpH', node, timeout=10))
    return jsonify({'ports': ports, 'scanned_at': datetime.datetime.utcnow().isoformat() + 'Z'})

