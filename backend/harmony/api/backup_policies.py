# -*- coding: utf-8 -*-
"""
Harmony — API Politiques de backup.

GET    /api/backup-policies              — liste les politiques
POST   /api/backup-policies              — créer une politique
DELETE /api/backup-policies/<id>         — supprimer une politique
POST   /api/backup-policies/<id>/apply   — appliquer à une liste de VMs
"""

import uuid
import logging
from datetime import datetime, timezone

from flask import Blueprint, jsonify, request
from harmony import db
from harmony.events import emitter
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.api.backup_policies')
bp = Blueprint('backup_policies', __name__)


@bp.route('/api/backup-policies', methods=['GET'])
def list_policies():
    """Retourne toutes les politiques de backup."""
    policies = db.load_backup_policies()
    return jsonify(policies)


@bp.route('/api/backup-policies', methods=['POST'])
def create_policy():
    """
    Crée une nouvelle politique de backup.
    Body : name, storage, cluster_id, retention_days (optionnel), compress (optionnel)
    """
    body = request.get_json(silent=True) or {}
    name = (body.get('name') or '').strip()
    storage = (body.get('storage') or '').strip()
    cluster_id = (body.get('cluster_id') or '').strip()
    retention_days = int(body.get('retention_days', 7))
    compress = (body.get('compress') or 'lzo').strip()

    if not name or not storage or not cluster_id:
        return jsonify({'error': 'name, storage et cluster_id sont requis'}), 400

    policy = {
        'id': str(uuid.uuid4()),
        'name': name,
        'cluster_id': cluster_id,
        'storage': storage,
        'retention_days': retention_days,
        'compress': compress,
        'created_at': datetime.now(timezone.utc).isoformat(),
    }
    db.save_backup_policy(policy)
    logger.info(f'[backup_policies] Politique créée: {policy["name"]} ({policy["id"]})')
    return jsonify(policy), 201


@bp.route('/api/backup-policies/<pid>', methods=['DELETE'])
def delete_policy(pid: str):
    """Supprime une politique de backup."""
    policy = db.get_backup_policy(pid)
    if not policy:
        return jsonify({'error': 'Politique non trouvée'}), 404

    db.delete_backup_policy(pid)
    logger.info(f'[backup_policies] Politique supprimée: {pid}')
    return jsonify({'status': 'deleted'})


@bp.route('/api/backup-policies/<pid>/apply', methods=['POST'])
def apply_policy(pid: str):
    """
    Applique la politique de backup à une liste de VMs.
    Body : vms = [{cluster_id, vmid, node, vm_type}, ...]
    Déclenche un backup vzdump pour chaque VM avec les paramètres de la politique.
    """
    policy = db.get_backup_policy(pid)
    if not policy:
        return jsonify({'error': 'Politique non trouvée'}), 404

    body = request.get_json(silent=True) or {}
    vms = body.get('vms', [])
    if not vms:
        return jsonify({'error': 'Liste vms non fournie ou vide'}), 400

    results = []
    for vm in vms:
        cluster_id = vm.get('cluster_id') or policy['cluster_id']
        vmid = vm.get('vmid')
        node = vm.get('node', '').strip()
        vm_type = vm.get('vm_type', 'qemu').strip()

        if not vmid or not node:
            results.append({
                'vmid': vmid,
                'node': node,
                'status': 'error',
                'message': 'vmid et node sont requis',
            })
            continue

        client = mgr.get(cluster_id)
        if not client:
            results.append({
                'vmid': vmid,
                'node': node,
                'status': 'error',
                'message': f'Cluster {cluster_id} non trouvé',
            })
            continue

        try:
            upid = client.create_backup(
                node=node,
                vmid=int(vmid),
                storage=policy['storage'],
                compress=policy['compress'],
                remove=0,
            )
            emitter.emit_vm('backup', cluster_id, node, vm_type, vmid)
            results.append({
                'vmid': vmid,
                'node': node,
                'status': 'ok',
                'upid': upid,
            })
        except Exception as e:
            logger.error(f'[backup_policies] apply {cluster_id}/{node}/{vmid}: {e}')
            results.append({
                'vmid': vmid,
                'node': node,
                'status': 'error',
                'message': str(e),
            })

    total = len(results)
    ok = sum(1 for r in results if r['status'] == 'ok')
    return jsonify({'policy_id': pid, 'total': total, 'success': ok, 'results': results})
