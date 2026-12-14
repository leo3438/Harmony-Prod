# -*- coding: utf-8 -*-
"""
Harmony — Export Terraform HCL.

GET /api/clusters/<cid>/terraform/export?format=hcl|json
GET /api/clusters/<cid>/terraform/stats
"""

import logging
from flask import Blueprint, jsonify, request, Response
from harmony.proxmox import manager as mgr
from harmony.api.errors import message, report_errors
from harmony.vm_layout import layout
import re

logger = logging.getLogger('harmony.api.terraform')
bp = Blueprint('terraform', __name__, url_prefix='/api/clusters')
report_errors(bp)

HCL_HEADER = '''terraform {
  required_providers {
    proxmox = {
      source  = "telmate/proxmox"
      version = "~> 2.9"
    }
  }
}

provider "proxmox" {
  pm_api_url = "https://%s:8006/api2/json"
}
'''


def _ident(name: str, vmid) -> str:
    """Identifiant Terraform unique : deux VM peuvent porter le même nom."""
    base = re.sub(r'[^a-zA-Z0-9_]', '_', name or 'vm')
    if not re.match(r'[A-Za-z_]', base):
        base = 'vm_' + base
    return f'{base}_{vmid}'


def _str(value) -> str:
    """Chaîne HCL : guillemets, barres et interpolations échappés."""
    text = str(value).replace('\\', '\\\\').replace('"', '\\"').replace('\n', ' ')
    return '"' + text.replace('${', '$${').replace('%{', '%%{') + '"'


def _qemu(vm: dict, lay: dict) -> str:
    out = [f'resource "proxmox_vm_qemu" "{_ident(vm.get("name"), vm["vmid"])}" {{',
           f'  name        = {_str(vm.get("name") or "vm" + str(vm["vmid"]))}',
           f'  target_node = {_str(vm["node"])}',
           f'  vmid        = {vm["vmid"]}',
           '',
           f'  cores  = {lay["cores"]}',
           f'  memory = {lay["memory"]}']
    if lay['iso']:
        out.append(f'  iso    = {_str(lay["iso"])}')
    for d in lay['disks']:
        kind = re.match(r'[a-z]+', d['slot'])[0]
        out += ['', '  disk {', f'    slot    = {d["slot"][len(kind):]}', f'    type    = {_str(kind)}',
                f'    storage = {_str(d["storage"])}', f'    size    = "{d["size"]}G"', '  }']
    for n in lay['nets']:
        out += ['', '  network {', f'    model  = {_str(n["model"])}', f'    bridge = {_str(n["bridge"])}']
        if n['tag']:
            out.append(f'    tag    = {n["tag"]}')
        out.append('  }')
    if lay['tags']:
        out += ['', f'  tags = {_str(lay["tags"])}']
    return '\n'.join(out) + '\n}\n'


def _lxc(vm: dict, lay: dict) -> str:
    out = [f'resource "proxmox_lxc" "{_ident(vm.get("name"), vm["vmid"])}" {{',
           f'  hostname    = {_str(vm.get("name") or "ct" + str(vm["vmid"]))}',
           f'  target_node = {_str(vm["node"])}',
           f'  vmid        = {vm["vmid"]}',
           '',
           f'  cores  = {lay["cores"]}',
           f'  memory = {lay["memory"]}']
    root = next((d for d in lay['disks'] if d['slot'] == 'rootfs'), None)
    if root:
        out += ['', '  rootfs {', f'    storage = {_str(root["storage"])}', f'    size    = "{root["size"]}G"', '  }']
    for d in lay['disks']:
        if d['slot'] != 'rootfs':
            out.append(f'  # {d["slot"]} : {d["storage"]}, {d["size"]} Go (point de montage à décrire à la main)')
    for i, n in enumerate(lay['nets']):
        out += ['', '  network {', f'    name   = "eth{i}"', f'    bridge = {_str(n["bridge"])}',
                f'    ip     = {_str(n["ip"] or "dhcp")}']
        if n['tag']:
            out.append(f'    tag    = {n["tag"]}')
        out.append('  }')
    if lay['tags']:
        out += ['', f'  tags = {_str(lay["tags"])}']
    return '\n'.join(out) + '\n}\n'


def _generate_hcl(cluster_id: str):
    """(HCL, VM non exportées avec la raison)"""
    from harmony.db import get_cluster
    client = mgr.require(cluster_id)
    blocks, skipped = [], []
    for vm in sorted(client.cluster_resources('vm'), key=lambda v: v['vmid']):
        if vm.get('template'):
            continue
        try:
            lay = layout(client, vm)
        except Exception as e:
            skipped.append(f'{vm["vmid"]} ({vm.get("name", "")}) : {message(e)}')
            continue
        blocks.append((_qemu if vm['type'] == 'qemu' else _lxc)(vm, lay))
    hcl = HCL_HEADER % ((get_cluster(cluster_id) or {}).get('host') or client.host)
    if skipped:
        hcl += '\n# Non exportées, configuration illisible :\n' + ''.join(f'#   {s}\n' for s in skipped)
    return hcl + ''.join('\n' + b for b in blocks), skipped


@bp.route('/<cluster_id>/terraform/export', methods=['GET'])
def export_terraform(cluster_id):
    """Exporte l'infrastructure Proxmox en Terraform HCL ou JSON."""
    fmt = request.args.get('format', 'hcl')
    hcl, skipped = _generate_hcl(cluster_id)

    if fmt == 'json':
        return jsonify({'content': hcl, 'format': 'hcl', 'skipped': skipped})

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
