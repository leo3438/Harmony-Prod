# -*- coding: utf-8 -*-
"""
Harmony — Import/Export YAML de VMs.

GET  /api/clusters/<cid>/vms/export-yaml
POST /api/clusters/<cid>/vms/import-yaml
"""

import logging
from flask import Blueprint, jsonify, request, Response
from harmony.proxmox import manager as mgr
from harmony.api.errors import report_errors

logger = logging.getLogger('harmony.api.vm_yaml')
bp = Blueprint('vm_yaml', __name__, url_prefix='/api/clusters')
report_errors(bp)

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
    yaml = _try_yaml()
    vms_data = [{
        'name': vm.get('name') or f"vm{vm['vmid']}",
        'type': vm['type'],
        'node': vm['node'],
        'vmid': vm['vmid'],
        'cores': vm.get('maxcpu', 1),
        'memory': vm.get('maxmem', 0) // (1024 * 1024),
        'disk': max(1, vm.get('maxdisk', 0) // (1024 ** 3)),
        'tags': vm.get('tags', ''),
    } for vm in mgr.require(cluster_id).cluster_resources('vm')]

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

    client = mgr.require(cluster_id)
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


        for vm in vms:
            name = vm.get('name', '').strip()
            vm_type = vm.get('type', 'qemu').strip()

            if not name:
                errors.append({'name': '(sans nom)', 'error': 'name est requis'})
                continue
            if vm_type not in ('qemu', 'lxc'):
                errors.append({'name': name, 'error': f'type invalide: {vm_type} (qemu ou lxc attendu)'})
                continue

            try:
                # Tenter de créer la VM via le client
                node = vm['node']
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
