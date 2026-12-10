# -*- coding: utf-8 -*-
"""
Harmony — API clonage VM/LXC.

POST /api/clusters/<id>/vms/<type>/<vmid>/clone
     body: { node, newid, name?, target?, storage?, full?, snapname?, description? }
     Renvoie: { upid, newid }

GET  /api/clusters/<id>/nextid
     Renvoie le prochain VMID disponible sur le cluster.
"""

import re
import logging
from flask import Blueprint, jsonify, request
from harmony.events import emitter
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.api.clone')
bp = Blueprint('clone', __name__, url_prefix='/api/clusters')

NAME_RE = re.compile(r'^[A-Za-z0-9_\-\.]{1,63}$')


def _client(cluster_id):
    c = mgr.get(cluster_id)
    if not c:
        return None, (jsonify({'error': f'Cluster {cluster_id} non connecté'}), 404)
    return c, None


def _validate_vm_type(vm_type):
    if vm_type not in ('qemu', 'lxc'):
        return jsonify({'error': 'vm_type doit être qemu ou lxc'}), 400
    return None


@bp.route('/<cluster_id>/nextid', methods=['GET'])
def next_vmid(cluster_id):
    client, err = _client(cluster_id)
    if err:
        return err
    try:
        vmid = client.qemu_next_id()
        return jsonify({'vmid': vmid})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/clone', methods=['POST'])
def clone_vm(cluster_id, vm_type, vmid):
    client, err = _client(cluster_id)
    if err:
        return err
    if (e := _validate_vm_type(vm_type)):
        return e

    body     = request.get_json(silent=True) or {}
    node     = body.get('node', '').strip()
    newid    = body.get('newid')
    name     = body.get('name', '').strip()
    target   = body.get('target', '').strip()
    storage  = body.get('storage', '').strip()
    full     = bool(body.get('full', True))
    snapname = body.get('snapname', '').strip()
    desc     = body.get('description', '').strip()

    if not node:
        return jsonify({'error': '"node" requis'}), 400
    if not newid or not isinstance(newid, int) or newid < 100:
        return jsonify({'error': '"newid" doit être un entier >= 100'}), 400
    if name and not NAME_RE.match(name):
        return jsonify({'error': 'Nom invalide (lettres, chiffres, - _ . uniquement, max 63 car.)'}), 400

    try:
        upid = client.vm_clone(
            node, vm_type, vmid, newid,
            name=name, target=target, storage=storage,
            full=full, snapname=snapname, description=desc,
        )
        logger.info(f'Clone lancé: {vm_type}/{vmid} -> {newid} ({name}) sur {target or node}')
        emitter.emit_vm('clone', cluster_id, node, vm_type, vmid, newid=newid, name=name)
        return jsonify({'upid': upid, 'newid': newid, 'status': 'ok'})
    except Exception as e:
        logger.warning(f'clone {vm_type}/{vmid} -> {newid}: {e}')
        return jsonify({'error': str(e)}), 500
