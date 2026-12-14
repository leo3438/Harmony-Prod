# -*- coding: utf-8 -*-
"""
Harmony — API historique des backups d'un nœud Proxmox.

GET  /api/clusters/<cid>/nodes/<node>/backup-history
       params: storage (optionnel), vmid (optionnel)
       Pour chaque storage actif du nœud supportant "backup",
       appelle client.storage_content(node, storage, content='backup')
       Retourne: {"backups": [...]}
       Chaque backup: {volid, vmid, ctime, size, notes, storage, format, node}

La restauration se fait par /api/restore (restore_wizard.py).

Note: Ce fichier est distinct de backups.py qui gère les backups par VM.
      Ici on liste l'ensemble des backups d'un nœud tous VMIDs confondus.
"""

import logging
from flask import Blueprint, jsonify, request
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.api.backup_history')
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

        backups, errors = [], []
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
                errors.append(f'{storage_id} : {ex}')

        # Trier du plus récent au plus ancien
        backups.sort(key=lambda b: b.get('ctime') or 0, reverse=True)
        if errors and len(errors) == len(storages_to_check):
            return jsonify({'error': 'Aucun stockage lisible : ' + ' ; '.join(errors)}), 502
        return jsonify({'backups': backups, 'errors': errors})

    except Exception as e:
        logger.warning(f'list_backup_history {cid}/{node}: {e}')
        return jsonify({'error': str(e)}), 502
