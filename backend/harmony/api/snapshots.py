# -*- coding: utf-8 -*-
"""
Harmony — API snapshots VM/LXC.

GET    /api/clusters/<id>/vms/<type>/<vmid>/snapshots?node=<node>
POST   /api/clusters/<id>/vms/<type>/<vmid>/snapshots
         body: { node, snapname, description?, vmstate? }
POST   /api/clusters/<id>/vms/<type>/<vmid>/snapshots/<snapname>/rollback
         body: { node }
DELETE /api/clusters/<id>/vms/<type>/<vmid>/snapshots/<snapname>?node=<node>
"""

import logging
from flask import Blueprint, jsonify, request
from harmony.events import emitter
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.api.snapshots')
bp = Blueprint('snapshots', __name__, url_prefix='/api/clusters')


def _client(cluster_id):
    c = mgr.get(cluster_id)
    if not c:
        return None, (jsonify({'error': f'Cluster {cluster_id} non connecté'}), 404)
    return c, None


def _validate_vm_type(vm_type):
    if vm_type not in ('qemu', 'lxc'):
        return jsonify({'error': 'vm_type doit être qemu ou lxc'}), 400
    return None


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/snapshots', methods=['GET'])
def list_snapshots(cluster_id, vm_type, vmid):
    client, err = _client(cluster_id)
    if err: return err
    if (e := _validate_vm_type(vm_type)): return e

    node = request.args.get('node', '').strip()
    if not node:
        return jsonify({'error': '"node" requis'}), 400

    try:
        snaps = client.vm_snapshots(node, vm_type, vmid)
        # Filtrer le snapshot "current" (état courant, pas un vrai snapshot)
        snaps = [s for s in snaps if s.get('name') != 'current']
        # Trier du plus récent au plus ancien
        snaps.sort(key=lambda s: s.get('snaptime', 0), reverse=True)
        return jsonify({'snapshots': snaps})
    except Exception as e:
        logger.warning(f'list_snapshots {cluster_id}/{vm_type}/{vmid}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/snapshots', methods=['POST'])
def create_snapshot(cluster_id, vm_type, vmid):
    client, err = _client(cluster_id)
    if err: return err
    if (e := _validate_vm_type(vm_type)): return e

    body = request.get_json(silent=True) or {}
    node     = body.get('node', '').strip()
    snapname = body.get('snapname', '').strip()
    desc     = body.get('description', '')
    vmstate  = bool(body.get('vmstate', False))

    if not node:     return jsonify({'error': '"node" requis'}), 400
    if not snapname: return jsonify({'error': '"snapname" requis'}), 400
    # PVE n'accepte que lettres, chiffres, tirets, underscores
    import re
    if not re.match(r'^[A-Za-z0-9_\-]{1,40}$', snapname):
        return jsonify({'error': 'Nom invalide (lettres, chiffres, - _ uniquement, max 40 car.)'}), 400

    try:
        upid = client.vm_snapshot_create(node, vm_type, vmid, snapname, desc, vmstate)
        logger.info(f'Snapshot créé: {snapname} sur {vm_type}/{vmid}@{node}')
        emitter.emit_vm('snapshot', cluster_id, node, vm_type, vmid, snapname=snapname)
        return jsonify({'upid': upid, 'status': 'ok'})
    except Exception as e:
        logger.warning(f'create_snapshot {snapname}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/snapshots/<snapname>/rollback', methods=['POST'])
def rollback_snapshot(cluster_id, vm_type, vmid, snapname):
    client, err = _client(cluster_id)
    if err: return err
    if (e := _validate_vm_type(vm_type)): return e

    body = request.get_json(silent=True) or {}
    node = body.get('node', '').strip()
    if not node: return jsonify({'error': '"node" requis'}), 400

    try:
        upid = client.vm_snapshot_rollback(node, vm_type, vmid, snapname)
        logger.info(f'Rollback vers {snapname} sur {vm_type}/{vmid}@{node}')
        return jsonify({'upid': upid, 'status': 'ok'})
    except Exception as e:
        logger.warning(f'rollback {snapname}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/snapshots/<snapname>', methods=['DELETE'])
def delete_snapshot(cluster_id, vm_type, vmid, snapname):
    client, err = _client(cluster_id)
    if err: return err
    if (e := _validate_vm_type(vm_type)): return e

    node = request.args.get('node', '').strip()
    if not node: return jsonify({'error': '"node" requis'}), 400

    try:
        upid = client.vm_snapshot_delete(node, vm_type, vmid, snapname)
        logger.info(f'Snapshot supprimé: {snapname} sur {vm_type}/{vmid}@{node}')
        return jsonify({'upid': upid, 'status': 'ok'})
    except Exception as e:
        logger.warning(f'delete_snapshot {snapname}: {e}')
        return jsonify({'error': str(e)}), 500
