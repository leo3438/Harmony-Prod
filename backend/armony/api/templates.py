# -*- coding: utf-8 -*-
"""
ArmonyProx — API Bibliothèque de templates.

GET  /<cluster_id>/templates?node=<node>   — liste les templates (ISO + CT templates)
POST /<cluster_id>/templates/deploy        — déployer un template (clone/création VM)
"""

import logging
from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.templates')
bp = Blueprint('templates', __name__)


@bp.route('/<cluster_id>/templates', methods=['GET'])
def list_templates(cluster_id: str):
    """
    Liste les templates disponibles sur un nœud (ISOs et templates CT).
    Paramètre query : node (obligatoire)
    """
    client = mgr.get(cluster_id)
    if not client:
        return jsonify({'error': f'Cluster {cluster_id} non trouvé'}), 404

    node = request.args.get('node', '').strip()
    if not node:
        return jsonify({'error': 'Paramètre node requis'}), 400

    try:
        templates = client.list_templates(node)
        return jsonify(templates)
    except Exception as e:
        logger.error(f'[templates] list {cluster_id}/{node}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/templates/deploy', methods=['POST'])
def deploy_template(cluster_id: str):
    """
    Déploie un template en créant une nouvelle VM QEMU ou LXC.
    Body attendu :
      node          — nœud cible
      template_volid — volid du template (ex: local:iso/debian.iso ou local:vztmpl/debian.tar.gz)
      vmid          — VMID de la nouvelle VM
      name          — nom de la VM (ou hostname pour LXC)
      storage       — storage pour les disques
      vm_type       — 'qemu' ou 'lxc' (défaut: déterminé depuis le volid)
      memory        — RAM en MB (défaut: 1024)
      cores         — nombre de vCPUs (défaut: 1)
      disk_size     — taille disque (ex: '20G') pour QEMU
      bridge        — bridge réseau (ex: 'vmbr0')
      password      — mot de passe root (LXC uniquement)
      start_after   — démarrer après création (défaut: false)
    """
    client = mgr.get(cluster_id)
    if not client:
        return jsonify({'error': f'Cluster {cluster_id} non trouvé'}), 404

    body = request.get_json(silent=True) or {}
    node = (body.get('node') or '').strip()
    template_volid = (body.get('template_volid') or '').strip()
    vmid = body.get('vmid')
    name = (body.get('name') or '').strip()
    storage = (body.get('storage') or '').strip()
    memory = int(body.get('memory', 1024))
    cores = int(body.get('cores', 1))
    disk_size = (body.get('disk_size') or '20G').strip()
    bridge = (body.get('bridge') or 'vmbr0').strip()
    password = body.get('password', '')
    start_after = bool(body.get('start_after', False))

    if not node or not template_volid or not vmid or not name or not storage:
        return jsonify({'error': 'node, template_volid, vmid, name et storage sont requis'}), 400

    # Déterminer le type de VM depuis le volid si non fourni
    vm_type = (body.get('vm_type') or '').strip()
    if not vm_type:
        if 'vztmpl' in template_volid:
            vm_type = 'lxc'
        else:
            vm_type = 'qemu'

    try:
        if vm_type == 'lxc':
            if not password:
                return jsonify({'error': 'password requis pour un container LXC'}), 400
            upid = client.create_lxc(
                node=node,
                vmid=int(vmid),
                hostname=name,
                memory=memory,
                swap=0,
                disk=disk_size,
                storage=storage,
                ostemplate=template_volid,
                password=password,
                bridge=bridge,
                start_after=start_after,
            )
        else:
            upid = client.create_vm(
                node=node,
                vmid=int(vmid),
                name=name,
                memory=memory,
                cores=cores,
                disk_size=disk_size,
                storage=storage,
                iso=template_volid,
                bridge=bridge,
                start_after=start_after,
            )
        logger.info(
            f'[templates] Déployé: cluster={cluster_id} vmid={vmid} type={vm_type} node={node}'
        )
        return jsonify({'status': 'ok', 'upid': upid, 'vmid': int(vmid), 'vm_type': vm_type}), 201
    except Exception as e:
        logger.error(f'[templates] deploy {cluster_id}/{node}/{vmid}: {e}')
        return jsonify({'error': str(e)}), 500
