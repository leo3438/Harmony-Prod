# -*- coding: utf-8 -*-
"""
Harmony — API migration live (intra-cluster).

GET  /api/clusters/<cid>/vms/<vm_type>/<vmid>/migrate/check
       params: node (requis), target (requis)
       Vérifie les préconditions de migration, telles que Proxmox les donne.
       Retourne: {"allowed": bool, "reasons": [...], "warnings": [...], "running": bool,
                  "local_disks": [...], "local_resources": [...]}

POST /api/clusters/<cid>/vms/<vm_type>/<vmid>/migrate
       body: {"node": "pve", "target": "pve2", "online": true,
              "storage": "local-lvm", "bwlimit": 0}
       Lance la migration live.
       Retourne: {"upid": "..."}
"""

import logging
from flask import Blueprint, jsonify, request
from harmony.api.rolling_update import _wait_task
from harmony.events import emitter
from harmony.proxmox import manager as mgr
from harmony.proxmox.client import PveApiError
from harmony.api.errors import report_errors

logger = logging.getLogger('harmony.api.live_migration')
bp = Blueprint('live_migration', __name__, url_prefix='/api/clusters')
report_errors(bp)

WHY = {  # ce que Proxmox reproche au nœud cible
    'unavailable_storages': 'stockages absents sur la cible',
    'unavailable-resources': 'ressources absentes sur la cible',
    'blocking-ha-resources': 'ressources HA qui bloquent',
    'blocking_ha_resources': 'ressources HA qui bloquent',
}


def _names(items) -> list:
    out = []
    for item in items or []:
        if isinstance(item, dict):
            item = item.get('volid') or item.get('sid') or item.get('name') or item.get('id') or str(item)
        out.append(str(item))
    return out


def verdict(result: dict, node: str, target: str, vm_type: str) -> dict:
    """La réponse de Proxmox, lue pour cette cible précise."""
    running = bool(result.get('running'))
    reasons, warnings = [], []
    if target == node:
        reasons.append(f'La VM est déjà sur {node}')
    blocked = (result.get('not_allowed_nodes') or {}).get(target)
    if blocked is not None:
        details = blocked.items() if isinstance(blocked, dict) else [('', blocked)]
        for key, value in details:
            what = WHY.get(key, key or 'refusé')
            listed = ', '.join(_names(value if isinstance(value, list) else [value]))
            reasons.append(f'{target} : {what}' + (f' ({listed})' if listed else ''))
    elif 'allowed_nodes' in result and target != node and target not in (result.get('allowed_nodes') or []):
        reasons.append(f'{target} n\'est pas une cible possible (nœud inconnu ou hors ligne)')
    local_disks = _names(result.get('local_disks'))
    local_resources = _names(result.get('local_resources'))
    mapped = _names(result.get('mapped-resources'))
    if running and local_resources and vm_type == 'qemu':
        reasons.append('Ressources locales (passthrough…) : migration à chaud impossible : ' + ', '.join(local_resources))
    if local_disks:
        warnings.append('Disques locaux : ils seront copiés vers la cible, ce qui peut être long : ' + ', '.join(local_disks))
    if mapped:
        warnings.append('Ressources mappées : vérifier qu\'elles existent sur la cible : ' + ', '.join(mapped))
    return {'allowed': not reasons, 'reasons': reasons, 'warnings': warnings, 'running': running,
            'local_disks': local_disks, 'local_resources': local_resources}


@bp.route('/<cid>/vms/<vm_type>/<int:vmid>/migrate/check', methods=['GET'])
def migrate_check(cid, vm_type, vmid):
    client = mgr.get(cid)
    if not client:
        return jsonify({'error': 'Cluster introuvable'}), 404

    if vm_type not in ('qemu', 'lxc'):
        return jsonify({'error': 'vm_type doit être qemu ou lxc'}), 400

    node = request.args.get('node', '').strip()
    target = request.args.get('target', '').strip()
    if not node:
        return jsonify({'error': '"node" requis'}), 400
    if not target:
        return jsonify({'error': '"target" requis'}), 400

    if vm_type == 'qemu':
        result = client.qemu_migrate_check(node, vmid, target)
    else:
        result = client.lxc_migrate_check(node, vmid, target)
    return jsonify(verdict(result, node, target, vm_type))


@bp.route('/<cid>/vms/<vm_type>/<int:vmid>/migrate', methods=['POST'])
def migrate(cid, vm_type, vmid):
    client = mgr.get(cid)
    if not client:
        return jsonify({'error': 'Cluster introuvable'}), 404

    if vm_type not in ('qemu', 'lxc'):
        return jsonify({'error': 'vm_type doit être qemu ou lxc'}), 400

    body    = request.get_json(silent=True) or {}
    node    = body.get('node', '').strip()
    target  = body.get('target', '').strip()
    online  = bool(body.get('online', True))
    storage = body.get('storage', '')
    bwlimit = body.get('bwlimit', 0)

    if not node:
        return jsonify({'error': '"node" requis'}), 400
    if not target:
        return jsonify({'error': '"target" requis'}), 400

    try:
        opts = {}
        if storage:
            opts['storage'] = storage
        if bwlimit:
            opts['bwlimit'] = int(bwlimit)

        if vm_type == 'qemu':
            if online:  # sans quoi Proxmox refuse de déplacer un disque local à chaud
                opts['with-local-disks'] = 1
            upid = client.qemu_migrate(node, vmid, target, online=online, **opts)
        else:
            # LXC migration utilise restart au lieu de online
            upid = client.lxc_migrate(node, vmid, target, restart=online, **opts)

        logger.info(f'Migration lancée: {vm_type}/{vmid}@{node} -> {target}')
        emitter.emit_migration(lambda: _wait_task(client, node, upid),
                               {'cluster_id': cid, 'node': node, 'vmid': vmid, 'target_node': target})
        return jsonify({'upid': upid})
    except PveApiError as e:
        logger.warning(f'migrate PVE error {cid}/{vm_type}/{vmid}: {e}')
        return jsonify({'error': str(e)}), e.status
    except Exception as e:
        logger.warning(f'migrate {cid}/{vm_type}/{vmid}: {e}')
        return jsonify({'error': str(e)}), 500
