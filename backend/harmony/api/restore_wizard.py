# -*- coding: utf-8 -*-
"""
Harmony — restauration d'une sauvegarde.

GET  /api/restore/backups?cluster_id   sauvegardes restaurables
GET  /api/restore/targets?cluster_id   nœuds, stockages et VM déjà présentes
POST /api/restore/execute              lance la restauration, renvoie l'UPID

Proxmox n'a pas de route « restore » : on recrée la VM (POST /nodes/<n>/qemu ou
/lxc) à partir de l'archive. L'UPID dit seulement que la tâche a démarré.
"""

import logging

from flask import Blueprint, jsonify, request

from harmony.api.backup_verify import list_backups
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.api.restore_wizard')
bp = Blueprint('restore_wizard', __name__, url_prefix='/api/restore')


def _client(cluster_id):
    client = mgr.get(cluster_id)
    if client is None:
        return None, (jsonify({'error': 'Cluster non connecté'}), 404)
    if client.get_type() != 'proxmox':
        return None, (jsonify({'error': 'Restauration possible uniquement sur Proxmox'}), 400)
    return client, None


@bp.route('/backups', methods=['GET'])
def get_backups():
    client, err = _client(request.args.get('cluster_id', ''))
    if err:
        return err
    try:
        backups, errors = list_backups(client)
    except Exception as e:
        return jsonify({'error': str(e)}), 502
    backups.sort(key=lambda b: b['created_at'], reverse=True)
    keys = ('volid', 'vmid', 'vm_name', 'vm_type', 'node', 'shared', 'created_at', 'size_bytes')
    return jsonify({'backups': [{k: b[k] for k in keys} for b in backups], 'errors': errors})


@bp.route('/targets', methods=['GET'])
def get_targets():
    client, err = _client(request.args.get('cluster_id', ''))
    if err:
        return err
    try:
        nodes = [
            {'node': n['node'], 'storages': [
                {'storage': s['storage'], 'content': s.get('content', ''), 'avail': s.get('avail')}
                for s in client.node_storage(n['node'])
                if s.get('active') and s.get('enabled', 1)
            ]}
            for n in client.nodes() if n.get('status') == 'online'
        ]
        vms = [{k: v[k] for k in ('vmid', 'name', 'type', 'status', 'node')} for v in client.vms()]
    except Exception as e:
        return jsonify({'error': str(e)}), 502
    return jsonify({'nodes': nodes, 'vms': vms})


@bp.route('/execute', methods=['POST'])
def execute_restore():
    data = request.get_json(silent=True) or {}
    client, err = _client(data.get('cluster_id', ''))
    if err:
        return err
    volid, node, storage, vmid = (data.get(k) for k in ('volid', 'node', 'storage', 'vmid'))
    if not (volid and node and storage):
        return jsonify({'error': 'Sauvegarde, nœud et stockage requis'}), 400
    if isinstance(vmid, bool) or not isinstance(vmid, int) or vmid < 100:
        return jsonify({'error': 'VMID invalide (100 minimum)'}), 400
    try:
        found, _ = list_backups(client)
        backup = next((b for b in found if b['volid'] == volid), None)
        if backup is None:
            return jsonify({'error': 'Sauvegarde introuvable'}), 404
        if not backup['vm_type']:
            return jsonify({'error': 'Type de sauvegarde non reconnu (VM ou conteneur ?)'}), 400
        upid = client.restore_backup(
            node, backup['vm_type'], vmid, volid, storage,
            # Copie à côté de l'original : nouvelles adresses MAC
            unique=vmid != backup['vmid'],
            force=data.get('overwrite') is True,
            start=data.get('start') is True,
        )
    except Exception as e:
        logger.warning('[restore] %s -> %s@%s : %s', volid, vmid, node, e)
        return jsonify({'error': str(e)}), 502
    logger.info('[restore] %s -> %s@%s', volid, vmid, node)
    return jsonify({'upid': upid}), 202
