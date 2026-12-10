# -*- coding: utf-8 -*-
"""
Harmony — Export Terraform HCL.

GET /api/clusters/<cid>/terraform/export?format=hcl|json
GET /api/clusters/<cid>/terraform/stats
"""

import logging
from flask import Blueprint, jsonify, request, Response
from harmony.proxmox import manager as mgr
from harmony.api.errors import report_errors

logger = logging.getLogger('harmony.api.terraform')
bp = Blueprint('terraform', __name__, url_prefix='/api/clusters')
report_errors(bp)

HCL_QEMU_TEMPLATE = '''
resource "proxmox_vm_qemu" "{name}" {{
  name        = "{name}"
  target_node = "{node}"
  vmid        = {vmid}

  cores  = {cores}
  memory = {memory}

  disk {{
    slot    = "scsi0"
    size    = "{disk_size}G"
    type    = "scsi"
    storage = "local-lvm"
  }}

  network {{
    model  = "virtio"
    bridge = "vmbr0"
  }}

  tags = "{tags}"
}}
'''

HCL_LXC_TEMPLATE = '''
resource "proxmox_lxc" "{name}" {{
  hostname    = "{name}"
  target_node = "{node}"
  vmid        = {vmid}

  rootfs {{
    storage = "local-lvm"
    size    = "{disk_size}G"
  }}

  memory = {memory}
  cores  = {cores}

  network {{
    name   = "eth0"
    bridge = "vmbr0"
    ip     = "dhcp"
  }}
}}
'''

HCL_HEADER = '''terraform {{
  required_providers {{
    proxmox = {{
      source  = "telmate/proxmox"
      version = "~> 2.9"
    }}
  }}
}}

provider "proxmox" {{
  pm_api_url = "https://{host}:8006/api2/json"
}}
'''

def _safe_name(name: str) -> str:
    """Convertit un nom en identifiant Terraform valide."""
    import re
    return re.sub(r'[^a-zA-Z0-9_-]', '_', name or 'vm')


def _generate_hcl(cluster_id: str) -> str:
    """Génère le HCL Terraform pour un cluster."""
    from harmony.db import get_cluster
    client = mgr.require(cluster_id)
    hcl = HCL_HEADER.format(host=(get_cluster(cluster_id) or {}).get('host') or client.host)
    for vm in client.cluster_resources('vm'):
        template = HCL_QEMU_TEMPLATE if vm['type'] == 'qemu' else HCL_LXC_TEMPLATE
        hcl += template.format(
            name=_safe_name(vm.get('name') or f"vm{vm['vmid']}"),
            node=vm['node'],
            vmid=vm['vmid'],
            cores=vm.get('maxcpu', 1),
            memory=vm.get('maxmem', 0) // (1024 * 1024),
            disk_size=max(1, vm.get('maxdisk', 0) // (1024 ** 3)),
            tags=vm.get('tags', ''),
        )
    return hcl


@bp.route('/<cluster_id>/terraform/export', methods=['GET'])
def export_terraform(cluster_id):
    """Exporte l'infrastructure Proxmox en Terraform HCL ou JSON."""
    fmt = request.args.get('format', 'hcl')
    hcl = _generate_hcl(cluster_id)

    if fmt == 'json':
        return jsonify({'content': hcl, 'format': 'hcl'})

    return Response(
        hcl,
        mimetype='text/plain',
        headers={'Content-Disposition': 'attachment; filename="main.tf"'}
    )


@bp.route('/<cluster_id>/terraform/stats', methods=['GET'])
def terraform_stats(cluster_id):
    """Retourne les statistiques pour l'export Terraform."""
    resources = mgr.require(cluster_id).cluster_resources()
    kinds = [r.get('type') for r in resources]
    return jsonify({
        'vm_count': kinds.count('qemu'),
        'lxc_count': kinds.count('lxc'),
        'nodes': [r['node'] for r in resources if r.get('type') == 'node'],
        'last_generated': None,
    })
