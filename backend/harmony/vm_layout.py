# -*- coding: utf-8 -*-
"""
Ce dont une VM ou un conteneur est fait, lu dans sa configuration Proxmox :
disques (stockage, taille), cartes réseau (pont, VLAN), image montée.
Sert aux exports YAML et Terraform, pour ne rien écrire en dur.
"""

import math
import re

DISK = re.compile(r'(scsi|virtio|sata|ide)\d+|rootfs|mp\d+')
NET = re.compile(r'net\d+')
UNITS = {'K': 1 / 1024 ** 2, 'M': 1 / 1024, 'G': 1, 'T': 1024}


def _options(value) -> dict:
    """« local-lvm:vm-100-disk-0,size=32G » → {'': 'local-lvm:vm-100-disk-0', 'size': '32G'}"""
    parts = str(value).split(',')
    opts = {'': parts[0]} if '=' not in parts[0] else {}
    for part in parts[0 if not opts else 1:]:
        key, _, val = part.partition('=')
        opts[key] = val
    return opts


def gigabytes(size: str) -> int:
    """« 32G », « 512M », « 1T » → Go entiers, arrondis au-dessus (au moins 1)."""
    m = re.fullmatch(r'([\d.]+)([KMGT]?)', size or '')
    if not m:
        return 0
    return max(1, math.ceil(float(m[1]) * UNITS.get(m[2] or 'G', 1)))


def _order(key: str):
    m = re.fullmatch(r'([a-z]+)(\d*)', key)
    return (m[1], int(m[2] or 0))


def layout(client, vm: dict) -> dict:
    """vm : ligne de cluster_resources. Lève une erreur si la configuration est illisible."""
    kind = vm['type']
    cfg = client.vm_config(vm['node'], kind, vm['vmid'])
    disks, nets, iso = [], [], None
    for key in sorted(cfg, key=_order):
        if DISK.fullmatch(key):
            opts = _options(cfg[key])
            volume = opts.get('') or opts.get('volume', '')
            if opts.get('media') == 'cdrom':
                if ':iso/' in volume:
                    iso = volume
                continue
            if volume in ('', 'none') or ':' not in volume:
                continue
            disks.append({'slot': key, 'storage': volume.split(':')[0], 'size': gigabytes(opts.get('size', ''))})
        elif NET.fullmatch(key):
            opts = _options(cfg[key])
            if kind == 'qemu':
                model = next((k for k in opts if k not in ('', 'bridge', 'tag', 'firewall', 'rate', 'queues', 'mtu', 'link_down')), 'virtio')
            else:
                model = 'veth'
            tag = opts.get('tag')
            nets.append({'slot': key, 'model': model, 'bridge': opts.get('bridge', ''),
                         'tag': int(tag) if tag and tag.isdigit() else None,
                         'ip': opts.get('ip') if kind == 'lxc' else None})
    return {
        'cores': int(cfg.get('cores') or vm.get('maxcpu') or 1),
        'memory': int(cfg.get('memory') or (vm.get('maxmem', 0) // 1024 ** 2)),
        'disks': disks, 'nets': nets, 'iso': iso,
        'tags': str(cfg.get('tags') or vm.get('tags') or ''),
    }
