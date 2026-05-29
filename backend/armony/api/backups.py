# -*- coding: utf-8 -*-
"""
ArmonyProx — API backups VM/LXC (vzdump).

GET    /api/clusters/<id>/vms/<type>/<vmid>/backups?node=<node>
         Optionnel: &storage=<storage>  (sinon cherche dans tous les storages backup)
GET    /api/clusters/<id>/nodes/<node>/backup-storages
         Liste les storages backup disponibles sur un noeud
POST   /api/clusters/<id>/vms/<type>/<vmid>/backups
         body: { node, storage, compress?, mode?, notes?, remove? }
POST   /api/clusters/<id>/vms/<type>/<vmid>/backups/restore
         body: { node, volid, storage, unique? }
DELETE /api/clusters/<id>/nodes/<node>/backups/<path:volid>
         Supprime un fichier de backup
"""

import logging
from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.backups')
bp = Blueprint('backups', __name__, url_prefix='/api/clusters')

VALID_COMPRESS = {'0', 'gzip', 'lzo', 'zstd'}
VALID_MODES    = {'snapshot', 'suspend', 'stop'}


def _client(cluster_id):
    c = mgr.get(cluster_id)
    if not c:
        return None, (jsonify({'error': f'Cluster {cluster_id} non connecté'}), 404)
    return c, None


def _validate_vm_type(vm_type):
    if vm_type not in ('qemu', 'lxc'):
        return jsonify({'error': 'vm_type doit être qemu ou lxc'}), 400
    return None


# ── Storages backup disponibles sur un noeud ──────────────────────────────────

@bp.route('/<cluster_id>/nodes/<node>/backup-storages', methods=['GET'])
def backup_storages(cluster_id, node):
    client, err = _client(cluster_id)
    if err:
        return err
    try:
        storages = client.node_storages(node, content='backup')
        return jsonify({'storages': storages})
    except Exception as e:
        logger.warning(f'backup_storages {cluster_id}/{node}: {e}')
        return jsonify({'error': str(e)}), 500


# ── Liste des backups d'une VM ────────────────────────────────────────────────

@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/backups', methods=['GET'])
def list_backups(cluster_id, vm_type, vmid):
    client, err = _client(cluster_id)
    if err:
        return err
    if (e := _validate_vm_type(vm_type)):
        return e

    node = request.args.get('node', '').strip()
    if not node:
        return jsonify({'error': '"node" requis'}), 400

    storage = request.args.get('storage', '').strip()

    try:
        # Si storage précisé, chercher directement dedans
        if storage:
            backups = client.list_vm_backups(node, storage, vmid)
            return jsonify({'backups': backups})

        # Sinon chercher dans tous les storages backup du noeud
        storages = client.node_storages(node, content='backup')
        all_backups = []
        for s in storages:
            sid = s.get('storage', '')
            if not sid:
                continue
            try:
                items = client.list_vm_backups(node, sid, vmid)
                for item in items:
                    item['_storage'] = sid   # annoter avec le storage source
                all_backups.extend(items)
            except Exception:
                pass

        # Trier du plus récent au plus ancien
        all_backups.sort(key=lambda b: b.get('ctime', 0), reverse=True)
        return jsonify({'backups': all_backups})
    except Exception as e:
        logger.warning(f'list_backups {cluster_id}/{vm_type}/{vmid}: {e}')
        return jsonify({'error': str(e)}), 500


# ── Lancer un backup ──────────────────────────────────────────────────────────

@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/backups', methods=['POST'])
def create_backup(cluster_id, vm_type, vmid):
    client, err = _client(cluster_id)
    if err:
        return err
    if (e := _validate_vm_type(vm_type)):
        return e

    body     = request.get_json(silent=True) or {}
    node     = body.get('node', '').strip()
    storage  = body.get('storage', '').strip()
    compress = body.get('compress', 'zstd')
    mode     = body.get('mode', 'snapshot')
    notes    = body.get('notes', '')
    remove   = int(bool(body.get('remove', False)))

    if not node:    return jsonify({'error': '"node" requis'}), 400
    if not storage: return jsonify({'error': '"storage" requis'}), 400
    if compress not in VALID_COMPRESS:
        return jsonify({'error': f'compress invalide (valeurs: {", ".join(VALID_COMPRESS)})'}), 400
    if mode not in VALID_MODES:
        return jsonify({'error': f'mode invalide (valeurs: {", ".join(VALID_MODES)})'}), 400

    try:
        upid = client.create_backup(node, vmid, storage, compress, mode, notes, remove)
        logger.info(f'Backup lancé: {vm_type}/{vmid}@{node} -> {storage}')
        return jsonify({'upid': upid, 'status': 'ok'})
    except Exception as e:
        logger.warning(f'create_backup {vm_type}/{vmid}: {e}')
        return jsonify({'error': str(e)}), 500


# ── Restaurer un backup ───────────────────────────────────────────────────────

@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/backups/restore', methods=['POST'])
def restore_backup(cluster_id, vm_type, vmid):
    client, err = _client(cluster_id)
    if err:
        return err
    if (e := _validate_vm_type(vm_type)):
        return e

    body    = request.get_json(silent=True) or {}
    node    = body.get('node', '').strip()
    volid   = body.get('volid', '').strip()   # ex: "local:backup/vzdump-qemu-100-..."
    storage = body.get('storage', '').strip()
    unique  = bool(body.get('unique', False))

    if not node:    return jsonify({'error': '"node" requis'}), 400
    if not volid:   return jsonify({'error': '"volid" requis'}), 400
    if not storage: return jsonify({'error': '"storage" requis'}), 400

    try:
        upid = client.restore_backup(node, vm_type, vmid, volid, storage, unique)
        logger.info(f'Restauration: {volid} -> {vm_type}/{vmid}@{node}')
        return jsonify({'upid': upid, 'status': 'ok'})
    except Exception as e:
        logger.warning(f'restore_backup {volid}: {e}')
        return jsonify({'error': str(e)}), 500


# ── Supprimer un backup ───────────────────────────────────────────────────────

@bp.route('/<cluster_id>/nodes/<node>/backups/<path:volid>', methods=['DELETE'])
def delete_backup(cluster_id, node, volid):
    client, err = _client(cluster_id)
    if err:
        return err

    # volid contient potentiellement des slashes (ex: local:backup/vzdump-...)
    # Flask <path:volid> capture tout
    storage = volid.split(':')[0] if ':' in volid else ''
    if not storage:
        return jsonify({'error': 'volid invalide (format: storage:backup/fichier)'}), 400

    try:
        upid = client.delete_backup(node, storage, volid)
        logger.info(f'Backup supprime: {volid}@{node}')
        return jsonify({'upid': upid, 'status': 'ok'})
    except Exception as e:
        logger.warning(f'delete_backup {volid}: {e}')
        return jsonify({'error': str(e)}), 500
