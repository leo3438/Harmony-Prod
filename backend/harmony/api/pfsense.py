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
from harmony.api.errors import report_errors
from harmony.plugins.guard import require_plugin

logger = logging.getLogger('harmony.api.pfsense')
bp = Blueprint('pfsense', __name__)
report_errors(bp)
PLUGIN_ID = 'plugin-pfsense'

def _get_vm_key(cluster_id: str, vmid: int) -> str:
    return f'{cluster_id}-{vmid}'


def _get_client(cluster_id: str, vmid: int):
    from harmony.integrations.pfsense_client import PfSenseClient
    conn = db.get_pfsense_connection(_get_vm_key(cluster_id, vmid))
    if not conn:
        raise RuntimeError('pfSense non connecté : renseigner ses identifiants')
    return PfSenseClient(
        host=conn['host'],
        user=conn['user'],
        password=conn['password'],
        port=int(conn.get('port', 443)),
    )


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

    if success:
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
        'system_info': system_info,
    })


@bp.route('/api/clusters/<cluster_id>/vms/qemu/<int:vmid>/pfsense/status', methods=['GET'])
@require_plugin(PLUGIN_ID)
def pfsense_status(cluster_id: str, vmid: int):
    return jsonify(_get_client(cluster_id, vmid).get_system_info())


@bp.route('/api/clusters/<cluster_id>/vms/qemu/<int:vmid>/pfsense/interfaces', methods=['GET'])
@require_plugin(PLUGIN_ID)
def pfsense_interfaces(cluster_id: str, vmid: int):
    return jsonify({'interfaces': _get_client(cluster_id, vmid).get_interfaces()})


@bp.route('/api/clusters/<cluster_id>/vms/qemu/<int:vmid>/pfsense/rules', methods=['GET'])
@require_plugin(PLUGIN_ID)
def pfsense_rules_list(cluster_id: str, vmid: int):
    return jsonify({'rules': _get_client(cluster_id, vmid).get_firewall_rules()})


@bp.route('/api/clusters/<cluster_id>/vms/qemu/<int:vmid>/pfsense/rules', methods=['POST'])
@require_plugin(PLUGIN_ID)
def pfsense_rules_create(cluster_id: str, vmid: int):
    _get_client(cluster_id, vmid).create_firewall_rule(request.get_json(silent=True) or {})
    return jsonify({'status': 'ok'})


@bp.route('/api/clusters/<cluster_id>/vms/qemu/<int:vmid>/pfsense/rules/<tracker>', methods=['DELETE'])
@require_plugin(PLUGIN_ID)
def pfsense_rules_delete(cluster_id: str, vmid: int, tracker: str):
    _get_client(cluster_id, vmid).delete_firewall_rule(tracker)
    return jsonify({'status': 'deleted'})


@bp.route('/api/clusters/<cluster_id>/vms/qemu/<int:vmid>/pfsense/dhcp', methods=['GET'])
@require_plugin(PLUGIN_ID)
def pfsense_dhcp(cluster_id: str, vmid: int):
    return jsonify({'leases': _get_client(cluster_id, vmid).get_dhcp_leases()})


@bp.route('/api/clusters/<cluster_id>/vms/qemu/<int:vmid>/pfsense/routes', methods=['GET'])
@require_plugin(PLUGIN_ID)
def pfsense_routes(cluster_id: str, vmid: int):
    return jsonify({'routes': _get_client(cluster_id, vmid).get_routes()})
