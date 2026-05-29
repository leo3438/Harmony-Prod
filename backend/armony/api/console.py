# -*- coding: utf-8 -*-
"""
ArmonyProx — API console VM/LXC.

POST /api/clusters/<id>/vms/<type>/<vmid>/console
     body: { node }
     Crée un ticket VNC/noVNC et renvoie l'URL console PVE prête à utiliser.

POST /api/clusters/<id>/vms/<type>/<vmid>/termproxy
     body: { node }
     Crée un ticket xterm pour le terminal série (QEMU) ou shell (LXC).
"""

import logging
from urllib.parse import quote
from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.console')
bp = Blueprint('console', __name__, url_prefix='/api/clusters')


def _client(cluster_id):
    c = mgr.get(cluster_id)
    if not c:
        return None, (jsonify({'error': f'Cluster {cluster_id} non connecté'}), 404)
    return c, None


def _validate_vm_type(vm_type):
    if vm_type not in ('qemu', 'lxc'):
        return jsonify({'error': 'vm_type doit être qemu ou lxc'}), 400
    return None


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/console', methods=['POST'])
def create_console(cluster_id, vm_type, vmid):
    """Crée un ticket noVNC et renvoie l'URL console + infos de connexion."""
    client, err = _client(cluster_id)
    if err:
        return err
    if (e := _validate_vm_type(vm_type)):
        return e

    body = request.get_json(silent=True) or {}
    node = body.get('node', '').strip()
    if not node:
        return jsonify({'error': '"node" requis'}), 400

    try:
        proxy = client.vm_vncproxy(node, vm_type, vmid, websocket=True)

        ticket   = proxy.get('ticket', '')
        port     = proxy.get('port', 5900)
        cert     = proxy.get('cert', '')

        # Construire l'URL de console PVE (noVNC intégré)
        console_type = 'kvm' if vm_type == 'qemu' else 'lxc'
        base = f'https://{client.host}:{client.port}'
        url  = (
            f'{base}/?console={console_type}'
            f'&vmid={vmid}'
            f'&node={node}'
            f'&ticket={quote(ticket, safe="")}'
            f'&novnc=1'
            f'&resize=scale'
        )

        return jsonify({
            'ticket':      ticket,
            'port':        port,
            'cert':        cert,
            'console_url': url,
            'host':        client.host,
            'pve_port':    client.port,
            'node':        node,
            'vmid':        vmid,
            'vm_type':     vm_type,
        })
    except Exception as e:
        logger.warning(f'create_console {cluster_id}/{vm_type}/{vmid}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/nodes/<node>/qemu/<int:vmid>/screenshot', methods=['GET'])
def vm_screenshot(cluster_id, node, vmid):
    """Capture l'écran de la VM et retourne une data URL base64."""
    import base64
    client, err = _client(cluster_id)
    if err:
        # Demo fallback: return a placeholder
        placeholder = (
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
        )
        return jsonify({'screenshot': f'data:image/png;base64,{placeholder}', 'demo': True})

    try:
        # PVE API: GET /nodes/{node}/qemu/{vmid}/screenshot
        png_bytes = client.get_raw(f'/nodes/{node}/qemu/{vmid}/screenshot')
        if isinstance(png_bytes, bytes):
            b64 = base64.b64encode(png_bytes).decode()
            return jsonify({'screenshot': f'data:image/png;base64,{b64}', 'demo': False})
        else:
            raise ValueError('Réponse inattendue depuis PVE')
    except Exception as e:
        logger.warning(f'vm_screenshot {cluster_id}/{node}/{vmid}: {e}')
        # Return demo placeholder
        placeholder = (
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
        )
        return jsonify({'screenshot': f'data:image/png;base64,{placeholder}', 'demo': True})


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/termproxy', methods=['POST'])
def create_termproxy(cluster_id, vm_type, vmid):
    """Crée un ticket terminal xterm."""
    client, err = _client(cluster_id)
    if err:
        return err
    if (e := _validate_vm_type(vm_type)):
        return e

    body = request.get_json(silent=True) or {}
    node = body.get('node', '').strip()
    if not node:
        return jsonify({'error': '"node" requis'}), 400

    try:
        proxy = client.vm_termproxy(node, vm_type, vmid)
        ticket = proxy.get('ticket', '')
        port   = proxy.get('port', 5900)

        base = f'https://{client.host}:{client.port}'
        url  = (
            f'{base}/?console=shell'
            f'&vmid={vmid}'
            f'&node={node}'
            f'&ticket={quote(ticket, safe="")}'
        )

        return jsonify({
            'ticket':      ticket,
            'port':        port,
            'console_url': url,
            'host':        client.host,
            'pve_port':    client.port,
        })
    except Exception as e:
        logger.warning(f'create_termproxy {cluster_id}/{vm_type}/{vmid}: {e}')
        return jsonify({'error': str(e)}), 500
