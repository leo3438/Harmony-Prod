# -*- coding: utf-8 -*-
"""
ArmonyProx — API découverte SSH des services.

POST /api/clusters/<cid>/vms/<vmtype>/<vmid>/discover
GET  /api/clusters/<cid>/vms/<vmtype>/<vmid>/discovery
GET  /api/discovery/inventory
"""

import json
import logging
import re
import threading
import uuid
import datetime

from flask import Blueprint, jsonify, request
from armony import db

logger = logging.getLogger('armony.api.discovery')
bp = Blueprint('discovery', __name__)


# ── Parsers ───────────────────────────────────────────────────────────────────

def parse_ports(raw: str) -> list:
    """Parse la sortie de ss -tulpn."""
    ports = []
    for line in raw.splitlines():
        line = line.strip()
        if not line or line.startswith('Netid') or line.startswith('State'):
            continue
        parts = line.split()
        if len(parts) < 5:
            continue
        proto = parts[0].lower()
        local = parts[4] if len(parts) > 4 else ''
        # Extraire le port depuis l'adresse locale (ex: *:80, 0.0.0.0:443, [::]:22)
        port_match = re.search(r':(\d+)$', local)
        port = int(port_match.group(1)) if port_match else 0
        pid_info = parts[-1] if 'pid=' in (parts[-1] if parts else '') else ''
        pid_match = re.search(r'pid=(\d+)', pid_info)
        proc_match = re.search(r'"([^"]+)"', pid_info)
        if port:
            ports.append({
                'proto': proto,
                'port': port,
                'local_address': local,
                'pid': pid_match.group(1) if pid_match else None,
                'process': proc_match.group(1) if proc_match else None,
            })
    return ports


def parse_services(raw: str) -> list:
    """Parse la sortie de systemctl list-units."""
    services = []
    for line in raw.splitlines():
        line = line.strip()
        if not line or line.startswith('UNIT') or line.startswith('Legend') or '●' in line:
            continue
        parts = line.split(None, 4)
        if len(parts) < 4:
            continue
        name = parts[0]
        if not name.endswith('.service'):
            continue
        services.append({
            'name': name,
            'load': parts[1] if len(parts) > 1 else '',
            'active': parts[2] if len(parts) > 2 else '',
            'sub': parts[3] if len(parts) > 3 else '',
            'description': parts[4] if len(parts) > 4 else '',
        })
    return services


def _run_discovery(disc_id: str, cluster_id: str, vmid: int, node: str,
                   ssh_host: str, ssh_port: int, ssh_user: str,
                   ssh_password: str, ssh_key: str):
    """Exécute la découverte SSH dans un thread daemon."""
    try:
        import paramiko
        import io

        client = paramiko.SSHClient()
        client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
        if ssh_key:
            pkey = paramiko.RSAKey.from_private_key(io.StringIO(ssh_key))
            client.connect(ssh_host, port=ssh_port, username=ssh_user, pkey=pkey, timeout=30)
        else:
            client.connect(ssh_host, port=ssh_port, username=ssh_user,
                           password=ssh_password, timeout=30)

        def run_cmd(cmd: str) -> str:
            try:
                _, stdout, _ = client.exec_command(cmd, timeout=30)
                return stdout.read().decode(errors='replace')
            except Exception:
                return ''

        raw_ports    = run_cmd('ss -tulpn 2>/dev/null || netstat -tulpn 2>/dev/null')
        raw_services = run_cmd('systemctl list-units --type=service --state=running --no-pager --plain 2>/dev/null')
        raw_os       = run_cmd('uname -a && cat /etc/os-release 2>/dev/null')
        raw_disk     = run_cmd('df -h 2>/dev/null')
        raw_mem      = run_cmd('free -m 2>/dev/null')
        raw_pkgs     = run_cmd('dpkg -l 2>/dev/null | head -50 || rpm -qa 2>/dev/null | head -50')

        client.close()

        ports    = parse_ports(raw_ports)
        services = parse_services(raw_services)

        disc = {
            'id': disc_id,
            'cluster_id': cluster_id,
            'vmid': vmid,
            'node': node,
            'ssh_host': ssh_host,
            'discovered_at': datetime.datetime.utcnow().isoformat(),
            'os_info': raw_os,
            'services_json': json.dumps(services),
            'ports_json': json.dumps(ports),
            'packages_json': raw_pkgs[:4096],
            'disk_info': raw_disk,
            'memory_info': raw_mem,
        }
        db.save_discovery(disc)

    except ImportError:
        disc = {
            'id': disc_id, 'cluster_id': cluster_id, 'vmid': vmid,
            'node': node, 'ssh_host': ssh_host,
            'discovered_at': datetime.datetime.utcnow().isoformat(),
            'os_info': 'ERREUR: paramiko non installé',
            'services_json': '[]', 'ports_json': '[]',
            'packages_json': '', 'disk_info': '', 'memory_info': '',
        }
        db.save_discovery(disc)
    except Exception as e:
        disc = {
            'id': disc_id, 'cluster_id': cluster_id, 'vmid': vmid,
            'node': node, 'ssh_host': ssh_host,
            'discovered_at': datetime.datetime.utcnow().isoformat(),
            'os_info': f'ERREUR: {e}',
            'services_json': '[]', 'ports_json': '[]',
            'packages_json': '', 'disk_info': '', 'memory_info': '',
        }
        db.save_discovery(disc)


def _disc_to_response(disc: dict) -> dict:
    """Convertit un enregistrement DB en réponse JSON."""
    try:
        services = json.loads(disc.get('services_json') or '[]')
    except Exception:
        services = []
    try:
        ports = json.loads(disc.get('ports_json') or '[]')
    except Exception:
        ports = []
    return {
        'id': disc['id'],
        'cluster_id': disc.get('cluster_id', ''),
        'vmid': disc.get('vmid', 0),
        'node': disc.get('node', ''),
        'ssh_host': disc.get('ssh_host', ''),
        'discovered_at': disc.get('discovered_at', ''),
        'os_info': disc.get('os_info', ''),
        'services': services,
        'ports': ports,
        'disk_info': disc.get('disk_info', ''),
        'memory_info': disc.get('memory_info', ''),
    }


# ── Routes ────────────────────────────────────────────────────────────────────

@bp.route('/api/clusters/<cluster_id>/vms/<vmtype>/<int:vmid>/discover', methods=['POST'])
def run_discovery(cluster_id: str, vmtype: str, vmid: int):
    body = request.get_json(silent=True) or {}
    ssh_host = body.get('ssh_host', '')
    if not ssh_host:
        return jsonify({'error': 'ssh_host requis'}), 400

    disc_id = str(uuid.uuid4())
    t = threading.Thread(
        target=_run_discovery,
        args=(
            disc_id, cluster_id, vmid,
            body.get('node', ''),
            ssh_host,
            int(body.get('ssh_port', 22)),
            body.get('ssh_user', 'root'),
            body.get('ssh_password', ''),
            body.get('ssh_key', ''),
        ),
        daemon=True
    )
    t.start()
    return jsonify({'discovery_id': disc_id})


@bp.route('/api/clusters/<cluster_id>/vms/<vmtype>/<int:vmid>/discovery', methods=['GET'])
def get_discovery(cluster_id: str, vmtype: str, vmid: int):
    try:
        disc = db.get_latest_discovery(cluster_id, vmid)
        if not disc:
            return jsonify(None)
        return jsonify(_disc_to_response(disc))
    except Exception as e:
        logger.warning(f'[discovery] get_discovery: {e}')
        return jsonify(None)


@bp.route('/api/discovery/inventory', methods=['GET'])
def get_inventory():
    try:
        all_discs = db.list_discoveries()
        return jsonify([_disc_to_response(d) for d in all_discs])
    except Exception as e:
        logger.warning(f'[discovery] get_inventory: {e}')
        return jsonify([])
