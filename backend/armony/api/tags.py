# -*- coding: utf-8 -*-
"""
ArmonyProx — API Tags VM/LXC.

GET /api/clusters/<cluster_id>/vms/<vm_type>/<vmid>/tags?node=
    — Récupère les tags d'une VM/container.

PUT /api/clusters/<cluster_id>/vms/<vm_type>/<vmid>/tags?node=
    — Définit les tags. Body JSON : {node, tags: ['web', 'prod']}

GET /api/clusters/<cluster_id>/tags
    — Liste tous les tags distincts utilisés dans le cluster.
"""

import logging
from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.tags')
bp = Blueprint('tags', __name__, url_prefix='/api/clusters')


def _get_client(cluster_id):
    client = mgr.get(cluster_id)
    if not client:
        return None, (jsonify({'error': f'Cluster {cluster_id} non connecté'}), 404)
    return client, None


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/tags', methods=['GET'])
def get_tags(cluster_id, vm_type, vmid):
    client, err = _get_client(cluster_id)
    if err:
        return err

    if vm_type not in ('qemu', 'lxc'):
        return jsonify({'error': 'vm_type doit être qemu ou lxc'}), 400

    node = request.args.get('node', '').strip()
    if not node:
        return jsonify({'error': 'Le paramètre "node" est requis'}), 400

    try:
        tags = client.vm_get_tags(node, vm_type, vmid)
        return jsonify({'tags': tags})
    except Exception as e:
        logger.warning(f'[tags] get_tags {vm_type}/{vmid}@{node}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/tags', methods=['PUT'])
def set_tags(cluster_id, vm_type, vmid):
    client, err = _get_client(cluster_id)
    if err:
        return err

    if vm_type not in ('qemu', 'lxc'):
        return jsonify({'error': 'vm_type doit être qemu ou lxc'}), 400

    body = request.get_json(silent=True) or {}
    node = (body.get('node') or request.args.get('node', '')).strip()
    tags = body.get('tags')

    if not node:
        return jsonify({'error': 'Le champ "node" est requis'}), 400
    if tags is None:
        return jsonify({'error': 'Le champ "tags" est requis (liste de strings)'}), 400
    if not isinstance(tags, list):
        return jsonify({'error': '"tags" doit être une liste'}), 400

    try:
        client.vm_set_tags(node, vm_type, vmid, tags)
        logger.info(f'[tags] set_tags {vm_type}/{vmid}@{node}: {tags}')
        return jsonify({'status': 'ok', 'tags': tags})
    except Exception as e:
        logger.warning(f'[tags] set_tags {vm_type}/{vmid}@{node}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/tags', methods=['GET'])
def list_cluster_tags(cluster_id):
    """Liste tous les tags distincts utilisés dans le cluster (toutes VMs/LXC)."""
    client, err = _get_client(cluster_id)
    if err:
        return err

    all_tags = set()
    try:
        resources = client.cluster_resources()
        for res in resources:
            if res.get('type') not in ('qemu', 'lxc'):
                continue
            tags_str = res.get('tags', '')
            if tags_str:
                for t in tags_str.replace(';', ',').split(','):
                    t = t.strip()
                    if t:
                        all_tags.add(t)
    except Exception as e:
        logger.warning(f'[tags] list_cluster_tags {cluster_id}: {e}')
        return jsonify({'error': str(e)}), 500

    return jsonify({'tags': sorted(all_tags)})
