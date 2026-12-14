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
from harmony.api.errors import message, report_errors
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.api.ipam')
bp = Blueprint('ipam', __name__)
report_errors(bp)

def _parse_ipconfig(ipconfig: str) -> str:
    """Extrait l'IP depuis ipconfig0=ip=192.168.x.x/24,..."""
    for part in ipconfig.split(','):
        if part.startswith('ip='):
            return part[3:].split('/')[0]
    return ''


def _parse_netconfig(netcfg: str) -> tuple:
    """Extrait (mac, bridge, ip) d'une carte réseau de VM ou de conteneur."""
    mac, bridge = '', ''
    for part in netcfg.split(','):
        if '=' in part:
            k, v = part.split('=', 1)
            if k in ('virtio', 'e1000', 'vmxnet3', 'rtl8139', 'hwaddr'):
                mac = v
            elif k == 'bridge':
                bridge = v
    ip = _parse_ipconfig(netcfg)  # conteneurs : l'adresse est sur la même ligne
    return mac, bridge, ip if ip not in ('dhcp', 'manual') else ''


def _agent_ips(client, node: str, vmid: int) -> dict:
    """{adresse MAC: IPv4}, si l'agent invité répond."""
    try:
        data = client.get(f'/nodes/{node}/qemu/{vmid}/agent/network-get-interfaces') or {}
    except Exception:
        return {}
    ips = {}
    for iface in data.get('result', []):
        for addr in iface.get('ip-addresses', []):
            if addr.get('ip-address-type') == 'ipv4':
                ips.setdefault(str(iface.get('hardware-address', '')).lower(), addr.get('ip-address', ''))
    return ips


def _cards(client, node: str, kind: str, vmid, config: dict, running: bool) -> list:
    """Cartes réseau d'une machine : adresse fixe, sinon celle que donne l'agent invité."""
    cards, agent = [], None
    for key, val in config.items():
        if not re.fullmatch(r'net\d+', key):
            continue
        mac, bridge, ip = _parse_netconfig(str(val))
        if not ip:
            ip = _parse_ipconfig(str(config.get(f'ipconfig{key[3:]}', '')))
            ip = '' if ip == 'dhcp' else ip
        if not ip and kind == 'qemu' and running:
            agent = _agent_ips(client, node, vmid) if agent is None else agent
            ip = agent.get(mac.lower(), '')
        cards.append({'iface': key, 'mac': mac, 'bridge': bridge, 'ip': ip})
    return cards


@bp.route('/api/clusters/<cluster_id>/vms/<kind>/<int:vmid>/addresses', methods=['GET'])
def vm_addresses(cluster_id: str, kind: str, vmid: int):
    """Cartes réseau et adresses d'une seule machine."""
    node = request.args.get('node', '')
    if kind not in ('qemu', 'lxc') or not node:
        return jsonify({'error': 'Type ou nœud manquant'}), 400
    client = mgr.require(cluster_id)
    config = client.get(f'/nodes/{node}/{kind}/{vmid}/config') or {}
    status = client.get(f'/nodes/{node}/{kind}/{vmid}/status/current') or {}
    return jsonify({'cards': _cards(client, node, kind, vmid, config, status.get('status') == 'running')})


@bp.route('/api/clusters/<cluster_id>/ipam', methods=['GET'])
def cluster_ipam(cluster_id: str):
    """IP de toutes les VM du cluster."""
    client = mgr.require(cluster_id)
    ips, errors, seen = [], [], {}
    for vm in client.vms():
        vmid, node, kind = vm['vmid'], vm['node'], vm['type']
        try:
            config = client.get(f'/nodes/{node}/{kind}/{vmid}/config') or {}
        except Exception as exc:
            errors.append(f"{vm['name']} : {message(exc)}")
            continue
        for card in _cards(client, node, kind, vmid, config, vm['status'] == 'running'):
            entry = {'vm_id': str(vmid), 'vm_name': vm['name'], 'cluster_id': cluster_id, 'node': node, **card}
            ip = entry['ip']
            if ip and ip in seen:
                entry['conflict'] = seen[ip]['conflict'] = True
            elif ip:
                seen[ip] = entry
            ips.append(entry)
    if errors and not ips:
        raise RuntimeError(' ; '.join(errors))
    return jsonify({'ips': ips, 'errors': errors})


@bp.route('/api/ipam/reservations', methods=['GET'])
def list_reservations():
    return jsonify({'reservations': db.load_ipam_reservations()})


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
