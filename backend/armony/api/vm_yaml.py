# -*- coding: utf-8 -*-
"""
ArmonyProx — Import/Export YAML de VMs.

GET  /api/clusters/<cid>/vms/export-yaml
POST /api/clusters/<cid>/vms/import-yaml
"""

import logging
from flask import Blueprint, jsonify, request, Response
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.vm_yaml')
bp = Blueprint('vm_yaml', __name__, url_prefix='/api/clusters')

DEMO_YAML = """vms:
  - name: nginx-prod
    type: qemu
    node: pve01
    vmid: 100
    cores: 4
    memory: 2048
    disk: 50
    tags: web,prod
    network: vmbr0
  - name: postgres-db
    type: qemu
    node: pve01
    vmid: 101
    cores: 2
    memory: 4096
    disk: 100
    tags: db,prod
    network: vmbr0
  - name: nginx-ct
    type: lxc
    node: pve02
    vmid: 200
    cores: 2
    memory: 512
    disk: 10
    tags: web
    network: vmbr0
"""


def _try_yaml():
    """Tente d'importer yaml, retourne None si non disponible."""
    try:
        import yaml
        return yaml
    except ImportError:
        return None


@bp.route('/<cluster_id>/vms/export-yaml', methods=['GET'])
def export_yaml(cluster_id):
    """Exporte toutes les VMs/LXC en YAML."""
    client = mgr.get(cluster_id)
    if not client:
        return Response(DEMO_YAML, mimetype='text/plain',
                        headers={'Content-Disposition': 'attachment; filename="fleet.yaml"'})

    yaml = _try_yaml()
    vms_data = []

    try:
        nodes = client.get_nodes()
        for node in nodes:
            node_name = node.get('node', node.get('name', 'pve'))

            try:
                for vm in client.get_vms(node_name):
                    vms_data.append({
                        'name': vm.get('name', f"vm{vm.get('vmid', 0)}"),
                        'type': 'qemu',
                        'node': node_name,
                        'vmid': vm.get('vmid', 0),
                        'cores': vm.get('cpus', vm.get('maxcpu', 1)),
                        'memory': vm.get('maxmem', 512 * 1024 * 1024) // (1024 * 1024),
                        'disk': max(1, vm.get('maxdisk', 10 * 1024 * 1024 * 1024) // (1024 * 1024 * 1024)),
                        'tags': vm.get('tags', ''),
                        'network': 'vmbr0',
                    })
            except Exception:
                pass

            try:
                for ct in client.get_containers(node_name):
                    vms_data.append({
                        'name': ct.get('name', f"ct{ct.get('vmid', 0)}"),
                        'type': 'lxc',
                        'node': node_name,
                        'vmid': ct.get('vmid', 0),
                        'cores': ct.get('cpus', ct.get('maxcpu', 1)),
                        'memory': ct.get('maxmem', 256 * 1024 * 1024) // (1024 * 1024),
                        'disk': max(1, ct.get('maxdisk', 5 * 1024 * 1024 * 1024) // (1024 * 1024 * 1024)),
                        'tags': ct.get('tags', ''),
                        'network': 'vmbr0',
                    })
            except Exception:
                pass
    except Exception:
        pass

    if not vms_data:
        return Response(DEMO_YAML, mimetype='text/plain',
                        headers={'Content-Disposition': 'attachment; filename="fleet.yaml"'})

    if yaml:
        content = yaml.dump({'vms': vms_data}, default_flow_style=False, allow_unicode=True)
    else:
        # Fallback sans PyYAML
        lines = ['vms:']
        for vm in vms_data:
            lines.append(f"  - name: {vm['name']}")
            for k, v in vm.items():
                if k != 'name':
                    lines.append(f"    {k}: {v}")
        content = '\n'.join(lines) + '\n'

    return Response(content, mimetype='text/plain',
                    headers={'Content-Disposition': 'attachment; filename="fleet.yaml"'})


@bp.route('/<cluster_id>/vms/import-yaml', methods=['POST'])
def import_yaml(cluster_id):
    """Importe des VMs depuis un YAML."""
    body = request.get_json(silent=True) or {}
    yaml_content = body.get('yaml_content', '')

    if not yaml_content:
        return jsonify({'error': 'yaml_content est requis'}), 400

    yaml = _try_yaml()
    created = []
    errors = []
    skipped = []

    try:
        if yaml:
            data = yaml.safe_load(yaml_content)
        else:
            return jsonify({'error': 'PyYAML non disponible — installez pyyaml'}), 503

        vms = data.get('vms', []) if isinstance(data, dict) else []
        if not vms:
            return jsonify({'error': 'Aucune VM définie dans le YAML'}), 400

        client = mgr.get(cluster_id)

        for vm in vms:
            name = vm.get('name', '').strip()
            vm_type = vm.get('type', 'qemu').strip()

            if not name:
                errors.append({'name': '(sans nom)', 'error': 'name est requis'})
                continue
            if vm_type not in ('qemu', 'lxc'):
                errors.append({'name': name, 'error': f'type invalide: {vm_type} (qemu ou lxc attendu)'})
                continue

            if not client:
                # Mode démo — simuler la création
                created.append({'name': name, 'vmid': 100 + len(created), 'node': vm.get('node', 'pve01')})
                continue

            try:
                # Tenter de créer la VM via le client
                node = vm.get('node', 'pve01')
                result = client.create_vm(node, {
                    'name': name,
                    'type': vm_type,
                    'cores': int(vm.get('cores', 2)),
                    'memory': int(vm.get('memory', 2048)),
                    'disk': int(vm.get('disk', 20)),
                })
                vmid = result.get('vmid', result) if isinstance(result, dict) else result
                created.append({'name': name, 'vmid': vmid, 'node': node})
            except Exception as e:
                err_str = str(e)
                if 'already' in err_str.lower() or 'exists' in err_str.lower():
                    skipped.append({'name': name, 'reason': f'VMID {vm.get("vmid", "?")} déjà existant'})
                else:
                    errors.append({'name': name, 'error': err_str})

    except Exception as e:
        return jsonify({'error': f'Erreur parsing YAML: {e}'}), 400

    return jsonify({
        'created': created,
        'errors': errors,
        'skipped': skipped,
    })
