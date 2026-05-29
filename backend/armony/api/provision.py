# -*- coding: utf-8 -*-
"""
ArmonyProx — API Provision VM/LXC (wizard de création).

GET  /<cluster_id>/provision/resources?node=<node>  — ressources disponibles (ISOs, templates, storages, bridges)
POST /<cluster_id>/provision/vm                     — créer une VM QEMU
POST /<cluster_id>/provision/lxc                    — créer un container LXC
"""

import logging
from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.provision')
bp = Blueprint('provision', __name__)


@bp.route('/<cluster_id>/provision/resources', methods=['GET'])
def provision_resources(cluster_id: str):
    """
    Retourne les ressources disponibles pour le wizard de création VM/LXC :
    ISOs, templates CT, storages et bridges réseau du nœud.
    """
    client = mgr.get(cluster_id)
    if not client:
        return jsonify({'error': f'Cluster {cluster_id} non trouvé'}), 404

    node = request.args.get('node', '').strip()
    if not node:
        return jsonify({'error': 'Paramètre node requis'}), 400

    try:
        resources = client.provision_resources(node)
        return jsonify(resources)
    except Exception as e:
        logger.error(f'[provision] resources {cluster_id}/{node}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/provision/vm', methods=['POST'])
def create_vm(cluster_id: str):
    """
    Crée une VM QEMU sur le cluster.
    Body attendu :
      node, vmid, name, memory, cores, disk_size, storage, iso, bridge
      cpu (optionnel, défaut kvm64), start_after (optionnel, défaut false)
    """
    client = mgr.get(cluster_id)
    if not client:
        return jsonify({'error': f'Cluster {cluster_id} non trouvé'}), 404

    body = request.get_json(silent=True) or {}
    node = body.get('node', '').strip()
    vmid = body.get('vmid')
    name = body.get('name', '').strip()
    memory = body.get('memory')
    cores = body.get('cores')
    disk_size = body.get('disk_size', '').strip()
    storage = body.get('storage', '').strip()
    iso = body.get('iso', '').strip()
    bridge = body.get('bridge', '').strip()
    cpu = body.get('cpu', 'kvm64').strip()
    start_after = bool(body.get('start_after', False))

    # Validation des champs obligatoires
    missing = [f for f, v in [
        ('node', node), ('vmid', vmid), ('name', name),
        ('memory', memory), ('cores', cores), ('disk_size', disk_size),
        ('storage', storage), ('iso', iso), ('bridge', bridge),
    ] if not v]
    if missing:
        return jsonify({'error': f'Champs manquants : {", ".join(missing)}'}), 400

    try:
        upid = client.create_vm(
            node=node,
            vmid=int(vmid),
            name=name,
            memory=int(memory),
            cores=int(cores),
            disk_size=disk_size,
            storage=storage,
            iso=iso,
            bridge=bridge,
            cpu=cpu,
            start_after=start_after,
        )
        logger.info(f'[provision] VM créée: cluster={cluster_id} vmid={vmid} node={node}')
        return jsonify({'status': 'ok', 'upid': upid, 'vmid': int(vmid)}), 201
    except Exception as e:
        logger.error(f'[provision] create_vm {cluster_id}/{node}/{vmid}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/provision/lxc', methods=['POST'])
def create_lxc(cluster_id: str):
    """
    Crée un container LXC sur le cluster.
    Body attendu :
      node, vmid, hostname, memory, swap, disk, storage, ostemplate, password, net0_bridge
      start_after (optionnel, défaut false)
    """
    client = mgr.get(cluster_id)
    if not client:
        return jsonify({'error': f'Cluster {cluster_id} non trouvé'}), 404

    body = request.get_json(silent=True) or {}
    node = body.get('node', '').strip()
    vmid = body.get('vmid')
    hostname = body.get('hostname', '').strip()
    memory = body.get('memory')
    swap = body.get('swap', 0)
    disk = body.get('disk', '').strip()
    storage = body.get('storage', '').strip()
    ostemplate = body.get('ostemplate', '').strip()
    password = body.get('password', '')
    bridge = body.get('net0_bridge', '').strip()
    start_after = bool(body.get('start_after', False))

    # Validation des champs obligatoires
    missing = [f for f, v in [
        ('node', node), ('vmid', vmid), ('hostname', hostname),
        ('memory', memory), ('disk', disk), ('storage', storage),
        ('ostemplate', ostemplate), ('password', password), ('net0_bridge', bridge),
    ] if not v]
    if missing:
        return jsonify({'error': f'Champs manquants : {", ".join(missing)}'}), 400

    try:
        upid = client.create_lxc(
            node=node,
            vmid=int(vmid),
            hostname=hostname,
            memory=int(memory),
            swap=int(swap),
            disk=disk,
            storage=storage,
            ostemplate=ostemplate,
            password=password,
            bridge=bridge,
            start_after=start_after,
        )
        logger.info(f'[provision] LXC créé: cluster={cluster_id} vmid={vmid} node={node}')
        return jsonify({'status': 'ok', 'upid': upid, 'vmid': int(vmid)}), 201
    except Exception as e:
        logger.error(f'[provision] create_lxc {cluster_id}/{node}/{vmid}: {e}')
        return jsonify({'error': str(e)}), 500
