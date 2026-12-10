# -*- coding: utf-8 -*-
"""
Harmony — API actions VM/LXC (start, stop, reboot, suspend, shutdown…).

POST /api/clusters/<cluster_id>/vms/<vm_type>/<vmid>/action
  Body JSON : { "action": "start|stop|reboot|suspend|shutdown|resume", "node": "pve01" }
  Response  : { "upid": "<PVE task UPID>", "status": "ok" }

GET  /api/clusters/<cluster_id>/vms/<vm_type>/<vmid>/status?node=<node>
  Response  : { "status": "running|stopped|...", "uptime": 12345, ... }
"""

import logging
from flask import Blueprint, jsonify, request
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.api.actions')
bp = Blueprint('actions', __name__, url_prefix='/api/clusters')

QEMU_ACTIONS = {'start', 'stop', 'reset', 'shutdown', 'reboot', 'suspend', 'resume'}
LXC_ACTIONS  = {'start', 'stop', 'shutdown', 'reboot'}
# Actions communes acceptées par tous les plugins non-Proxmox
GENERIC_ACTIONS = {'start', 'stop', 'reboot', 'shutdown', 'reset'}


def _get_client(cluster_id):
    client = mgr.get(cluster_id)
    if not client:
        return None, (jsonify({'error': f'Cluster {cluster_id} non connecté'}), 404)
    return client, None


def _is_proxmox(client) -> bool:
    """Retourne True si le client est un ProxmoxClient natif."""
    return hasattr(client, 'get_type') and client.get_type() == 'proxmox'


@bp.route('/<cluster_id>/vms/<vm_type>/<vmid>/action', methods=['POST'])
def vm_action(cluster_id, vm_type, vmid):
    """Lance une action de cycle de vie sur une VM ou container."""
    client, err = _get_client(cluster_id)
    if err:
        return err

    body   = request.get_json(silent=True) or {}
    action = body.get('action', '').strip()
    node   = body.get('node', '').strip()

    if not node:
        return jsonify({'error': 'Le champ "node" est requis'}), 400

    if _is_proxmox(client):
        # Validation stricte pour Proxmox (vm_type + actions spécifiques)
        if vm_type not in ('qemu', 'lxc'):
            return jsonify({'error': 'vm_type doit être qemu ou lxc'}), 400
        allowed = QEMU_ACTIONS if vm_type == 'qemu' else LXC_ACTIONS
        if action not in allowed:
            return jsonify({'error': f'Action invalide pour {vm_type}. Valeurs possibles : {sorted(allowed)}'}), 400
        # vmid doit être entier pour Proxmox
        try:
            vmid_val = int(vmid)
        except (ValueError, TypeError):
            return jsonify({'error': 'vmid doit être un entier pour Proxmox'}), 400
    else:
        # Plugins génériques : accepter toutes les actions communes
        if action not in GENERIC_ACTIONS:
            return jsonify({'error': f'Action invalide. Valeurs possibles : {sorted(GENERIC_ACTIONS)}'}), 400
        vmid_val = vmid  # string vmid pour VMware/XCP-ng/Docker/etc.

    # Vérifier si un gel HARD est actif
    try:
        from harmony.db import get_active_freeze
        freeze = get_active_freeze()
        if freeze and freeze.get('severity') == 'hard':
            return jsonify({'error': f"Gel des changements actif : {freeze['title']}. Actions bloquées jusqu'au {freeze['end_dt']}."}), 423
    except Exception:
        pass  # Ne pas bloquer si la vérification échoue

    try:
        result = client.vm_action(node, vm_type, vmid_val, action)
        upid = result if isinstance(result, str) else result.get('upid', result.get('status', 'ok'))
        logger.info(f'Action {action} sur {vm_type}/{vmid_val}@{node} (cluster {cluster_id}) → {upid}')
        # Émettre l'événement webhook
        try:
            from harmony.events import emitter
            emitter.emit(f'vm.{action}', {
                'cluster_id': cluster_id,
                'vmid': vmid_val,
                'node': node,
                'vm_type': vm_type,
                'action': action,
            })
        except Exception:
            pass  # Ne pas bloquer la réponse si l'émission échoue
        return jsonify({'upid': upid, 'status': 'ok'})
    except Exception as e:
        logger.warning(f'Action {action} échouée sur {vm_type}/{vmid}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/vms/<vm_type>/<vmid>/status', methods=['GET'])
def vm_status(cluster_id, vm_type, vmid):
    """Récupère le statut courant d'une VM/container (pour rafraîchir après action)."""
    client, err = _get_client(cluster_id)
    if err:
        return err

    node = request.args.get('node', '').strip()
    if not node:
        return jsonify({'error': 'Le paramètre "node" est requis'}), 400

    try:
        if _is_proxmox(client):
            # Proxmox : utiliser les méthodes natives pour compatibilité totale
            try:
                vmid_int = int(vmid)
            except (ValueError, TypeError):
                return jsonify({'error': 'vmid doit être un entier pour Proxmox'}), 400
            if vm_type == 'qemu':
                data = client.qemu_status(node, vmid_int)
            else:
                data = client.lxc_status(node, vmid_int)
        else:
            # Plugins génériques : utiliser l'interface commune
            data = client.vm_status(node, vm_type, vmid)
        return jsonify(data)
    except Exception as e:
        return jsonify({'error': str(e)}), 500
