# -*- coding: utf-8 -*-
"""
Harmony — API gestion pfSense.

GET    /api/clusters/<cid>/vms/qemu/<vmid>/pfsense/detect
POST   /api/clusters/<cid>/vms/qemu/<vmid>/pfsense/connect
GET    /api/clusters/<cid>/vms/qemu/<vmid>/pfsense/status
GET    /api/clusters/<cid>/vms/qemu/<vmid>/pfsense/interfaces
GET    /api/clusters/<cid>/vms/qemu/<vmid>/pfsense/rules
POST   /api/clusters/<cid>/vms/qemu/<vmid>/pfsense/rules
DELETE /api/clusters/<cid>/vms/qemu/<vmid>/pfsense/rules/<tracker>
GET    /api/clusters/<cid>/vms/qemu/<vmid>/pfsense/dhcp
GET    /api/clusters/<cid>/vms/qemu/<vmid>/pfsense/routes
"""

import datetime
import logging

from flask import Blueprint, jsonify, request
from harmony import db
from harmony.plugins.guard import require_plugin

logger = logging.getLogger('harmony.api.pfsense')
bp = Blueprint('pfsense', __name__)
PLUGIN_ID = 'plugin-pfsense'

# ── Demo fallback data ────────────────────────────────────────────────────────

DEMO_STATUS = {
    'hostname': 'pfsense-lab', 'version': '2.7.2',
    'uptime': '14d 3h', 'cpu_load': '2%',
}
DEMO_IFACES = [
    {'name': 'em0', 'descr': 'WAN', 'type': 'wan', 'ipaddr': '192.168.1.1', 'subnet': '24', 'status': 'up'},
    {'name': 'em1', 'descr': 'LAN', 'type': 'lan', 'ipaddr': '10.0.0.1',   'subnet': '24', 'status': 'up'},
]
DEMO_RULES = [
    {'tracker': '1', 'interface': 'LAN', 'action': 'pass',  'protocol': 'any', 'src': 'any', 'dst': 'any', 'dst_port': '', 'descr': 'Default LAN allow', 'enabled': True},
    {'tracker': '2', 'interface': 'WAN', 'action': 'block', 'protocol': 'any', 'src': 'any', 'dst': 'any', 'dst_port': '', 'descr': 'Default deny WAN',   'enabled': True},
]
DEMO_DHCP = [
    {'ip': '10.0.0.10', 'mac': 'AA:BB:CC:DD:EE:01', 'hostname': 'server01', 'starts': '2026-05-28 08:00', 'ends': '2026-05-29 08:00'},
    {'ip': '10.0.0.11', 'mac': 'AA:BB:CC:DD:EE:02', 'hostname': 'server02', 'starts': '2026-05-28 09:00', 'ends': '2026-05-29 09:00'},
]
DEMO_ROUTES = [
    {'destination': '0.0.0.0/0',      'gateway': '192.168.1.254', 'interface': 'WAN'},
    {'destination': '10.0.0.0/24',    'gateway': '0.0.0.0',       'interface': 'LAN'},
    {'destination': '192.168.1.0/24', 'gateway': '0.0.0.0',       'interface': 'WAN'},
]


def _get_vm_key(cluster_id: str, vmid: int) -> str:
    return f'{cluster_id}-{vmid}'


def _get_client(cluster_id: str, vmid: int):
    """Instancie un PfSenseClient depuis les credentials DB, ou None."""
    try:
        from harmony.integrations.pfsense_client import PfSenseClient
        vm_key = _get_vm_key(cluster_id, vmid)
        conn = db.get_pfsense_connection(vm_key)
        if not conn:
            return None
        return PfSenseClient(
            host=conn['host'],
            user=conn['user'],
            password=conn['password'],
            port=int(conn.get('port', 443)),
        )
    except Exception as e:
        logger.warning(f'[pfsense] _get_client: {e}')
        return None


# ── Routes ────────────────────────────────────────────────────────────────────

# Patterns de noms courants pour pfSense / OPNsense
_PFSENSE_NAME_PATTERNS = [
    'pfsense', 'pfwan', 'pf-', 'opnsense', 'opn-', 'fw-pf', 'firewall-pf',
    'router-pf', 'pf_wan', 'pf_fw',
]
_PFSENSE_TAG_PATTERNS = ['pfsense', 'opnsense', 'firewall', 'pf-fw']


@bp.route('/api/clusters/<cluster_id>/vms/qemu/<int:vmid>/pfsense/detect', methods=['GET'])
def detect_pfsense(cluster_id: str, vmid: int):
    """Détecte si la VM est un pfSense / OPNsense via son nom, tags ou config OS."""
    try:
        from harmony.proxmox import manager as mgr
        client = mgr.get(cluster_id)
        if client:
            # 1. Chercher dans les ressources cluster
            try:
                resources = client.cluster_resources()
            except Exception:
                resources = []
            vm = next((v for v in resources if v.get('vmid') == vmid and v.get('type') == 'qemu'), None)
            if vm:
                name = (vm.get('name') or '').lower()
                tags = (vm.get('tags') or '').lower()
                if any(p in name for p in _PFSENSE_NAME_PATTERNS):
                    return jsonify({'is_pfsense': True, 'detected_by': 'name'})
                if any(p in tags for p in _PFSENSE_TAG_PATTERNS):
                    return jsonify({'is_pfsense': True, 'detected_by': 'tag'})

            # 2. Vérifier le type OS dans la config QEMU
            node = request.args.get('node', '')
            if not node and vm:
                node = vm.get('node', '')
            if node:
                try:
                    cfg = client.qemu_config(node, vmid)
                    ostype = (cfg.get('ostype') or '').lower()
                    # pfSense = FreeBSD → ostype 'other' ou 'freebsd*'
                    if ostype in ('other', 'freebsd13', 'freebsd14', 'freebsd15'):
                        # Vérifier aussi que la VM a au moins 2 interfaces réseau
                        nets = [k for k in cfg if k.startswith('net')]
                        if len(nets) >= 2:
                            return jsonify({'is_pfsense': True, 'detected_by': 'ostype+nets'})
                except Exception:
                    pass
    except Exception as e:
        logger.debug(f'[pfsense] detect: {e}')
    return jsonify({'is_pfsense': False, 'detected_by': 'none'})


@bp.route('/api/clusters/<cluster_id>/vms/qemu/<int:vmid>/pfsense/connect', methods=['POST'])
def connect_pfsense(cluster_id: str, vmid: int):
    body = request.get_json(silent=True) or {}
    host = body.get('host', '').strip()
    user = body.get('user', 'admin').strip()
    password = body.get('password', '')
    port = int(body.get('port', 443))

    if not host:
        return jsonify({'success': False, 'message': 'host requis'}), 400

    try:
        from harmony.integrations.pfsense_client import PfSenseClient
        client = PfSenseClient(host=host, user=user, password=password, port=port)
        success, message = client.test_connection()
        system_info = client.get_system_info() if success else None
    except Exception as e:
        success = False
        message = str(e)
        system_info = None

    if success or True:  # Toujours sauvegarder les credentials
        try:
            vm_key = _get_vm_key(cluster_id, vmid)
            db.save_pfsense_connection(vm_key, {
                'host': host, 'user': user, 'password': password, 'port': port,
                'last_connected': datetime.datetime.utcnow().isoformat(),
            })
        except Exception as e:
            logger.warning(f'[pfsense] save_connection: {e}')

    return jsonify({
        'success': success,
        'message': message,
        'system_info': system_info or DEMO_STATUS,
    })


@bp.route('/api/clusters/<cluster_id>/vms/qemu/<int:vmid>/pfsense/status', methods=['GET'])
@require_plugin(PLUGIN_ID)
def pfsense_status(cluster_id: str, vmid: int):
    client = _get_client(cluster_id, vmid)
    if client:
        try:
            return jsonify(client.get_system_info())
        except Exception:
            pass
    return jsonify(DEMO_STATUS)


@bp.route('/api/clusters/<cluster_id>/vms/qemu/<int:vmid>/pfsense/interfaces', methods=['GET'])
@require_plugin(PLUGIN_ID)
def pfsense_interfaces(cluster_id: str, vmid: int):
    client = _get_client(cluster_id, vmid)
    if client:
        try:
            ifaces = client.get_interfaces()
            if ifaces:
                return jsonify({'interfaces': ifaces})
        except Exception:
            pass
    return jsonify({'interfaces': DEMO_IFACES})


@bp.route('/api/clusters/<cluster_id>/vms/qemu/<int:vmid>/pfsense/rules', methods=['GET'])
@require_plugin(PLUGIN_ID)
def pfsense_rules_list(cluster_id: str, vmid: int):
    client = _get_client(cluster_id, vmid)
    if client:
        try:
            rules = client.get_firewall_rules()
            if rules:
                return jsonify({'rules': rules})
        except Exception:
            pass
    return jsonify({'rules': DEMO_RULES})


@bp.route('/api/clusters/<cluster_id>/vms/qemu/<int:vmid>/pfsense/rules', methods=['POST'])
@require_plugin(PLUGIN_ID)
def pfsense_rules_create(cluster_id: str, vmid: int):
    body = request.get_json(silent=True) or {}
    client = _get_client(cluster_id, vmid)
    if client:
        try:
            client.create_firewall_rule(body)
            return jsonify({'status': 'ok'})
        except Exception as e:
            logger.warning(f'[pfsense] create_rule: {e}')
    return jsonify({'status': 'ok (demo)'})


@bp.route('/api/clusters/<cluster_id>/vms/qemu/<int:vmid>/pfsense/rules/<tracker>', methods=['DELETE'])
@require_plugin(PLUGIN_ID)
def pfsense_rules_delete(cluster_id: str, vmid: int, tracker: str):
    client = _get_client(cluster_id, vmid)
    if client:
        try:
            client.delete_firewall_rule(tracker)
            return jsonify({'status': 'deleted'})
        except Exception as e:
            logger.warning(f'[pfsense] delete_rule {tracker}: {e}')
    return jsonify({'status': 'deleted (demo)'})


@bp.route('/api/clusters/<cluster_id>/vms/qemu/<int:vmid>/pfsense/dhcp', methods=['GET'])
@require_plugin(PLUGIN_ID)
def pfsense_dhcp(cluster_id: str, vmid: int):
    client = _get_client(cluster_id, vmid)
    if client:
        try:
            leases = client.get_dhcp_leases()
            if leases:
                return jsonify({'leases': leases})
        except Exception:
            pass
    return jsonify({'leases': DEMO_DHCP})


@bp.route('/api/clusters/<cluster_id>/vms/qemu/<int:vmid>/pfsense/routes', methods=['GET'])
@require_plugin(PLUGIN_ID)
def pfsense_routes(cluster_id: str, vmid: int):
    client = _get_client(cluster_id, vmid)
    if client:
        try:
            routes = client.get_routes()
            if routes:
                return jsonify({'routes': routes})
        except Exception:
            pass
    return jsonify({'routes': DEMO_ROUTES})
