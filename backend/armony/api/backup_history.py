# -*- coding: utf-8 -*-
"""
ArmonyProx — API historique des backups d'un nœud Proxmox.

GET  /api/clusters/<cid>/nodes/<node>/backup-history
       params: storage (optionnel), vmid (optionnel)
       Pour chaque storage actif du nœud supportant "backup",
       appelle client.storage_content(node, storage, content='backup')
       Retourne: {"backups": [...]}
       Chaque backup: {volid, vmid, ctime, size, notes, storage, format, node}

POST /api/clusters/<cid>/nodes/<node>/backup-history/restore
       body: {"vmid": 100, "storage": "local", "volid": "local:backup/...",
              "vm_type": "qemu", "target_vmid": 200 (optionnel)}
       Appelle client.restore_backup(node, vm_type, vmid, archive=volid, storage=storage)
       Retourne: {"upid": "..."}

Note: Ce fichier est distinct de backups.py qui gère les backups par VM.
      Ici on liste l'ensemble des backups d'un nœud tous VMIDs confondus.
"""

import logging
from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.backup_history')
bp = Blueprint('backup_history', __name__, url_prefix='/api/clusters')


@bp.route('/<cid>/nodes/<node>/backup-history', methods=['GET'])
def list_backup_history(cid, node):
    client = mgr.get(cid)
    if not client:
        return jsonify({'error': 'Cluster introuvable'}), 404

    storage_filter = request.args.get('storage', '').strip()
    vmid_filter = request.args.get('vmid', '').strip()

    try:
        # Déterminer les storages à interroger
        if storage_filter:
            storages_to_check = [storage_filter]
        else:
            # Récupérer tous les storages actifs du nœud qui supportent "backup"
            all_storages = client.node_storages(node, content='backup')
            storages_to_check = [s.get('storage', '') for s in all_storages if s.get('storage')]

        backups = []
        for storage_id in storages_to_check:
            if not storage_id:
                continue
            try:
                items = client.storage_content(node, storage_id, content='backup')
                for item in items:
                    # Filtre optionnel par vmid
                    if vmid_filter and str(item.get('vmid', '')) != vmid_filter:
                        continue
                    entry = {
                        'volid':   item.get('volid', ''),
                        'vmid':    item.get('vmid'),
                        'ctime':   item.get('ctime'),
                        'size':    item.get('size'),
                        'notes':   item.get('notes', ''),
                        'storage': storage_id,
                        'format':  item.get('format', ''),
                        'node':    node,
                    }
                    backups.append(entry)
            except Exception as ex:
                logger.debug(f'backup_history {cid}/{node}/{storage_id}: {ex}')

        # Trier du plus récent au plus ancien
        backups.sort(key=lambda b: b.get('ctime') or 0, reverse=True)
        return jsonify({'backups': backups})

    except Exception as e:
        logger.warning(f'list_backup_history {cid}/{node}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cid>/nodes/<node>/backup-history/restore', methods=['POST'])
def restore_from_history(cid, node):
    client = mgr.get(cid)
    if not client:
        return jsonify({'error': 'Cluster introuvable'}), 404

    body = request.get_json(silent=True) or {}
    vmid     = body.get('vmid')
    storage  = body.get('storage', '').strip()
    volid    = body.get('volid', '').strip()
    vm_type  = body.get('vm_type', 'qemu').strip()
    target_vmid = body.get('target_vmid')

    if vmid is None:
        return jsonify({'error': '"vmid" requis'}), 400
    if not storage:
        return jsonify({'error': '"storage" requis'}), 400
    if not volid:
        return jsonify({'error': '"volid" requis'}), 400
    if vm_type not in ('qemu', 'lxc'):
        return jsonify({'error': 'vm_type doit être qemu ou lxc'}), 400

    try:
        restore_vmid = target_vmid if target_vmid is not None else vmid
        upid = client.restore_backup(node, vm_type, int(restore_vmid), volid, storage)
        logger.info(f'Restauration depuis historique: {volid} -> {vm_type}/{restore_vmid}@{node}')
        return jsonify({'upid': upid})
    except Exception as e:
        logger.warning(f'restore_from_history {cid}/{node}: {e}')
        return jsonify({'error': str(e)}), 500
