# -*- coding: utf-8 -*-
"""
Harmony — API IPAM (gestion des IPs).

GET  /api/clusters/<cid>/ipam
POST /api/ipam/reservations
GET  /api/ipam/reservations
DELETE /api/ipam/reservations/<id>
"""

import ipaddress
import logging
import subprocess
import platform
import re
import uuid
from flask import Blueprint, jsonify, request
from harmony import db
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.api.ipam')
bp = Blueprint('ipam', __name__)

DEMO_IPS = [
    {'vm_id': '100', 'vm_name': 'nginx-prod',    'cluster_id': 'demo', 'node': 'pve01', 'ip': '192.168.1.100', 'mac': 'AA:BB:CC:11:22:33', 'bridge': 'vmbr0', 'iface': 'net0'},
    {'vm_id': '101', 'vm_name': 'postgres-db',   'cluster_id': 'demo', 'node': 'pve01', 'ip': '192.168.1.101', 'mac': 'AA:BB:CC:11:22:34', 'bridge': 'vmbr0', 'iface': 'net0'},
    {'vm_id': '102', 'vm_name': 'k8s-master',    'cluster_id': 'demo', 'node': 'pve02', 'ip': '192.168.1.50',  'mac': 'AA:BB:CC:11:22:35', 'bridge': 'vmbr0', 'iface': 'net0'},
    {'vm_id': '103', 'vm_name': 'k8s-worker-01', 'cluster_id': 'demo', 'node': 'pve02', 'ip': '192.168.1.51',  'mac': 'AA:BB:CC:11:22:36', 'bridge': 'vmbr0', 'iface': 'net0'},
    {'vm_id': '200', 'vm_name': 'nginx-ct',      'cluster_id': 'demo', 'node': 'pve01', 'ip': '192.168.1.200', 'mac': 'AA:BB:CC:11:22:37', 'bridge': 'vmbr0', 'iface': 'net0'},
]


def _parse_ipconfig(ipconfig: str) -> str:
    """Extrait l'IP depuis ipconfig0=ip=192.168.x.x/24,..."""
    for part in ipconfig.split(','):
        if part.startswith('ip='):
            return part[3:].split('/')[0]
    return ''


def _parse_netconfig(netcfg: str) -> tuple:
    """Extrait (mac, bridge) depuis net0=virtio=AA:BB...,bridge=vmbr0."""
    mac, bridge = '', ''
    for part in netcfg.split(','):
        if '=' in part:
            k, v = part.split('=', 1)
            if k in ('virtio', 'e1000', 'vmxnet3', 'rtl8139'):
                mac = v
            elif k == 'bridge':
                bridge = v
    return mac, bridge


@bp.route('/api/clusters/<cluster_id>/ipam', methods=['GET'])
def cluster_ipam(cluster_id: str):
    """Scanne toutes les VMs du cluster et extrait leurs IPs."""
    client = mgr.get(cluster_id)
    if not client:
        return jsonify({'ips': DEMO_IPS, 'demo': True})

    try:
        vms = client.get_vms()
        ips = []
        seen_ips: dict = {}

        for vm in vms:
            vmid = vm.get('vmid')
            vm_name = vm.get('name', f'VM {vmid}')
            node = vm.get('node', '')
            vm_type = vm.get('type', 'qemu')

            try:
                config = client.get(f'/nodes/{node}/{vm_type}/{vmid}/config')
                for key, val in config.items():
                    if key.startswith('net') and key[3:].isdigit():
                        mac, bridge = _parse_netconfig(str(val))
                        ip_key = f'ipconfig{key[3:]}'
                        ip = _parse_ipconfig(str(config.get(ip_key, '')))

                        if not ip and vm.get('status') == 'running':
                            try:
                                agent_data = client.get(f'/nodes/{node}/{vm_type}/{vmid}/agent/network-get-interfaces')
                                for iface in agent_data.get('result', []):
                                    for addr in iface.get('ip-addresses', []):
                                        if addr.get('ip-address-type') == 'ipv4':
                                            ip = addr.get('ip-address', '')
                                            break
                            except Exception:
                                pass

                        entry = {
                            'vm_id': str(vmid),
                            'vm_name': vm_name,
                            'cluster_id': cluster_id,
                            'node': node,
                            'ip': ip or '',
                            'mac': mac,
                            'bridge': bridge,
                            'iface': key,
                        }
                        if ip:
                            if ip in seen_ips:
                                entry['conflict'] = True
                                seen_ips[ip]['conflict'] = True
                            else:
                                seen_ips[ip] = entry
                        ips.append(entry)
            except Exception:
                pass

        return jsonify({'ips': ips, 'demo': False})
    except Exception as e:
        logger.warning(f'[ipam] cluster_ipam {cluster_id}: {e}')
        return jsonify({'ips': DEMO_IPS, 'demo': True})


@bp.route('/api/ipam/reservations', methods=['GET'])
def list_reservations():
    try:
        reservations = db.load_ipam_reservations()
        return jsonify({'reservations': reservations})
    except Exception as e:
        logger.warning(f'[ipam] list_reservations: {e}')
        return jsonify({'reservations': []})


@bp.route('/api/ipam/reservations', methods=['POST'])
def create_reservation():
    body = request.get_json(silent=True) or {}
    ip = body.get('ip', '').strip()
    if not ip:
        return jsonify({'error': 'ip requis'}), 400

    reservation = {
        'id': str(uuid.uuid4()),
        'ip': ip,
        'label': body.get('label', ''),
        'vm_id': body.get('vm_id', ''),
        'cluster_id': body.get('cluster_id', ''),
    }
    try:
        db.save_ipam_reservation(reservation)
        return jsonify({'status': 'ok', 'id': reservation['id']}), 201
    except Exception as e:
        logger.warning(f'[ipam] create_reservation: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/api/ipam/reservations/<rid>', methods=['DELETE'])
def delete_reservation(rid: str):
    try:
        db.delete_ipam_reservation(rid)
        return jsonify({'status': 'deleted'})
    except Exception as e:
        logger.warning(f'[ipam] delete_reservation: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/api/ipam/ping', methods=['POST'])
def ping_ip():
    """Ping une IP et retourne {alive, latency_ms}."""
    body = request.get_json(silent=True) or {}
    ip = body.get('ip', '').strip()
    if not ip:
        return jsonify({'error': 'ip requis'}), 400
    try:
        ip = str(ipaddress.ip_address(ip))
    except ValueError:
        # Refuse aussi une option glissée à la place de l'adresse (« -f »)
        return jsonify({'error': 'adresse IP invalide'}), 400

    try:
        is_win = platform.system() == 'Windows'
        if is_win:
            cmd = ['ping', '-n', '1', '-w', '1000', ip]
        else:
            # Délai d'une seconde : macOS le compte en millisecondes
            wait = '1000' if platform.system() == 'Darwin' else '1'
            cmd = ['ping', '-c', '1', '-W', wait, ip]

        result = subprocess.run(cmd, capture_output=True, text=True, timeout=5)
        output = result.stdout + result.stderr
        alive = result.returncode == 0

        # Extraire la latence depuis la sortie
        latency_ms = None
        if is_win:
            m = re.search(r'Average = (\d+)ms', output) or re.search(r'time=(\d+)ms', output)
        else:
            m = re.search(r'time=(\d+\.?\d*) ms', output)
        if m:
            try:
                latency_ms = float(m.group(1))
            except Exception:
                pass

        return jsonify({'alive': alive, 'latency_ms': latency_ms})
    except FileNotFoundError:
        return jsonify({'error': "la commande ping n'est pas installée"}), 503
    except subprocess.TimeoutExpired:
        return jsonify({'alive': False, 'latency_ms': None})
    except Exception as e:
        logger.warning(f'[ipam] ping {ip}: {e}')
        return jsonify({'alive': False, 'latency_ms': None})
