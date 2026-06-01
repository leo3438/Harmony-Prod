# -*- coding: utf-8 -*-
"""
ArmonyProx — API Disk Manager.

GET /api/clusters/<cluster_id>/vms/<vm_type>/<vmid>/disks?node=
    — Liste les disques d'une VM/container parsés depuis la config PVE.

PUT /api/clusters/<cluster_id>/vms/<vm_type>/<vmid>/disks/<disk>/resize?node=
    — Redimensionne un disque. Body JSON : {node, size}
"""

import re
import logging
from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.disks')
bp = Blueprint('disks', __name__, url_prefix='/api/clusters')

# Clés de disque QEMU reconnues (avec préfixe interface)
_QEMU_DISK_PREFIXES = ('scsi', 'virtio', 'ide', 'sata')
# Clés de disque LXC reconnues
_LXC_DISK_PREFIXES = ('rootfs', 'mp')

_SIZE_RE = re.compile(r'^(\d+(?:\.\d+)?)\s*([KMGT]?)$', re.IGNORECASE)

_UNIT_BYTES = {
    '': 1,
    'K': 1024,
    'M': 1024 ** 2,
    'G': 1024 ** 3,
    'T': 1024 ** 4,
}


def _size_to_bytes(size_str: str) -> int:
    """Convertit '32G', '500M', '8G' en bytes. Retourne 0 si non parseable."""
    if not size_str:
        return 0
    m = _SIZE_RE.match(size_str.strip())
    if not m:
        return 0
    value = float(m.group(1))
    unit = m.group(2).upper()
    return int(value * _UNIT_BYTES.get(unit, 1))


def _parse_disks(config: dict, vm_type: str) -> list:
    """
    Parse les disques depuis la config PVE.

    QEMU : scsi0, virtio0, ide0, sata0 ...
    LXC  : rootfs, mp0, mp1 ...

    Retourne une liste de dicts avec : key, storage, volname, size, size_bytes,
    media, interface, mountpoint.
    """
    disks = []

    for key, val in config.items():
        if not isinstance(val, str):
            continue

        if vm_type == 'qemu':
            # Vérifier si la clé est un disque QEMU connu
            interface = None
            for prefix in _QEMU_DISK_PREFIXES:
                if re.match(rf'^{prefix}\d+$', key):
                    interface = prefix
                    break
            if interface is None:
                continue

            # Parser la valeur : "local-lvm:vm-100-disk-0,size=32G,..."
            # ou "local:iso/debian.iso,media=cdrom"
            parts = val.split(',')
            if not parts:
                continue

            vol_part = parts[0].strip()
            options = {}
            for p in parts[1:]:
                if '=' in p:
                    k, v = p.split('=', 1)
                    options[k.strip()] = v.strip()

            # Détecter cdrom (ignorer)
            media = options.get('media', 'disk')
            if media == 'cdrom':
                continue

            # Extraire storage:volname
            if ':' in vol_part:
                storage, volname = vol_part.split(':', 1)
            else:
                storage = ''
                volname = vol_part

            size_str = options.get('size', '')
            size_bytes = _size_to_bytes(size_str)
            disks.append({
                'key': key,
                'storage': storage,
                'volname': volname,
                'size': size_str,
                'size_gb': round(size_bytes / (1024 ** 3), 1) if size_bytes else 0,
                'size_bytes': size_bytes,
                'format': options.get('format', 'raw'),
                'raw': val,
                'media': media,
                'interface': interface,
                'mountpoint': None,
            })

        elif vm_type == 'lxc':
            # Vérifier si la clé est un disque LXC
            is_disk = False
            for prefix in _LXC_DISK_PREFIXES:
                if key == prefix or re.match(rf'^{prefix}\d+$', key):
                    is_disk = True
                    break
            if not is_disk:
                continue

            # Parser la valeur : "local-lvm:subvol-100-disk-0,size=8G,mp=/data"
            parts = val.split(',')
            if not parts:
                continue

            vol_part = parts[0].strip()
            options = {}
            for p in parts[1:]:
                if '=' in p:
                    k, v = p.split('=', 1)
                    options[k.strip()] = v.strip()

            if ':' in vol_part:
                storage, volname = vol_part.split(':', 1)
            else:
                storage = ''
                volname = vol_part

            size_str = options.get('size', '')
            size_bytes = _size_to_bytes(size_str)
            mountpoint = options.get('mp')

            disks.append({
                'key': key,
                'storage': storage,
                'volname': volname,
                'size': size_str,
                'size_gb': round(size_bytes / (1024 ** 3), 1) if size_bytes else 0,
                'size_bytes': size_bytes,
                'format': None,
                'raw': val,
                'media': 'disk',
                'interface': 'lxc',
                'mountpoint': mountpoint,
            })

    # Trier par clé pour un affichage cohérent
    disks.sort(key=lambda d: d['key'])
    return disks


def _get_client(cluster_id):
    client = mgr.get(cluster_id)
    if not client:
        return None, (jsonify({'error': f'Cluster {cluster_id} non connecté'}), 404)
    return client, None


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/disks', methods=['GET'])
def list_disks(cluster_id, vm_type, vmid):
    client, err = _get_client(cluster_id)
    if err:
        return err

    if vm_type not in ('qemu', 'lxc'):
        return jsonify({'error': 'vm_type doit être qemu ou lxc'}), 400

    node = request.args.get('node', '').strip()
    if not node:
        return jsonify({'error': 'Le paramètre "node" est requis'}), 400

    try:
        if vm_type == 'qemu':
            config = client.qemu_config(node, vmid)
        else:
            config = client.lxc_config(node, vmid)

        disks = _parse_disks(config, vm_type)
        return jsonify({'disks': disks})
    except Exception as e:
        logger.warning(f'[disks] list_disks {vm_type}/{vmid}@{node}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/disks/<disk>/resize', methods=['PUT'])
def resize_disk(cluster_id, vm_type, vmid, disk):
    client, err = _get_client(cluster_id)
    if err:
        return err

    if vm_type not in ('qemu', 'lxc'):
        return jsonify({'error': 'vm_type doit être qemu ou lxc'}), 400

    body = request.get_json(silent=True) or {}
    node = (body.get('node') or request.args.get('node', '')).strip()
    size = (body.get('size') or '').strip()

    if not node:
        return jsonify({'error': 'Le champ "node" est requis'}), 400
    if not size:
        return jsonify({'error': 'Le champ "size" est requis (ex: "+10G" ou "50G")'}), 400

    try:
        result = client.vm_resize_disk(node, vm_type, vmid, disk, size)
        logger.info(f'[disks] resize {vm_type}/{vmid}@{node} disk={disk} size={size} → {result}')
        return jsonify({'status': 'ok', 'result': result or ''})
    except Exception as e:
        logger.warning(f'[disks] resize échoué {vm_type}/{vmid}@{node} disk={disk}: {e}')
        return jsonify({'error': str(e)}), 500
