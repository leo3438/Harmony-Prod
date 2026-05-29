# -*- coding: utf-8 -*-
"""
ArmonyProx — API GPU/PCI passthrough pour VMs QEMU.

GET    /api/clusters/<cid>/nodes/<node>/pci
         Liste les devices PCI/PCIe du nœud (pour GPU passthrough).
         Retourne: {"devices": [...]}

GET    /api/clusters/<cid>/vms/qemu/<vmid>/pci
         params: node (requis)
         Lit la config QEMU et extrait les hostpci0..hostpci9.
         Retourne: {"pci_devices": [{"slot": "hostpci0", "config": "..."}, ...]}

POST   /api/clusters/<cid>/vms/qemu/<vmid>/pci
         body: {"node": "pve", "slot": "hostpci0", "pci_id": "0000:01:00",
                "pcie": true, "rombar": true, "x_vga": false}
         Ajoute/modifie un device PCI passthrough sur la VM.
         Retourne: {"ok": true}

DELETE /api/clusters/<cid>/vms/qemu/<vmid>/pci/<slot>
         params: node (requis)
         Supprime un slot hostpci de la VM.
         Retourne: {"ok": true}
"""

import logging
from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.gpu')
bp = Blueprint('gpu', __name__, url_prefix='/api/clusters')

VALID_SLOTS = {f'hostpci{i}' for i in range(10)}


def _client(cid):
    c = mgr.get(cid)
    if not c:
        return None, (jsonify({'error': 'Cluster introuvable'}), 404)
    return c, None


@bp.route('/<cid>/nodes/<node>/pci', methods=['GET'])
def node_pci_list(cid, node):
    client, err = _client(cid)
    if err:
        return err
    try:
        devices = client._get(f'/nodes/{node}/hardware/pci') or []
        # Normaliser les champs attendus
        normalized = []
        for d in devices:
            normalized.append({
                'id':                   d.get('id', ''),
                'vendor_name':          d.get('vendor_name', ''),
                'device_name':          d.get('device_name', ''),
                'class':                d.get('class', ''),
                'iommugroup':           d.get('iommugroup'),
                'subsystem_device_name': d.get('subsystem_device_name', ''),
            })
        return jsonify({'devices': normalized})
    except Exception as e:
        logger.warning(f'node_pci_list {cid}/{node}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cid>/vms/qemu/<int:vmid>/pci', methods=['GET'])
def vm_pci_list(cid, vmid):
    client, err = _client(cid)
    if err:
        return err

    node = request.args.get('node', '').strip()
    if not node:
        return jsonify({'error': '"node" requis'}), 400

    try:
        config = client.qemu_config(node, vmid)
        pci_devices = []
        for i in range(10):
            slot = f'hostpci{i}'
            if slot in config:
                pci_devices.append({'slot': slot, 'config': config[slot]})
        return jsonify({'pci_devices': pci_devices})
    except Exception as e:
        logger.warning(f'vm_pci_list {cid}/{vmid}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cid>/vms/qemu/<int:vmid>/pci', methods=['POST'])
def vm_pci_add(cid, vmid):
    client, err = _client(cid)
    if err:
        return err

    body   = request.get_json(silent=True) or {}
    node   = body.get('node', '').strip()
    slot   = body.get('slot', '').strip()
    pci_id = body.get('pci_id', '').strip()
    pcie   = bool(body.get('pcie', False))
    rombar = bool(body.get('rombar', True))
    x_vga  = bool(body.get('x_vga', False))

    if not node:
        return jsonify({'error': '"node" requis'}), 400
    if not slot or slot not in VALID_SLOTS:
        return jsonify({'error': f'"slot" invalide (hostpci0..hostpci9)'}), 400
    if not pci_id:
        return jsonify({'error': '"pci_id" requis'}), 400

    # Construire la chaîne de config ex: "0000:01:00,pcie=1,rombar=1"
    flags = []
    if pcie:
        flags.append('pcie=1')
    if rombar:
        flags.append('rombar=1')
    if x_vga:
        flags.append('x-vga=1')
    config_str = pci_id
    if flags:
        config_str += ',' + ','.join(flags)

    try:
        client.vm_config_update(node, 'qemu', vmid, **{slot: config_str})
        logger.info(f'PCI passthrough ajouté: {slot}={config_str} sur VM {vmid}@{node}')
        return jsonify({'ok': True})
    except Exception as e:
        logger.warning(f'vm_pci_add {cid}/{vmid}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cid>/vms/qemu/<int:vmid>/pci/<slot>', methods=['DELETE'])
def vm_pci_remove(cid, vmid, slot):
    client, err = _client(cid)
    if err:
        return err

    node = request.args.get('node', '').strip()
    if not node:
        return jsonify({'error': '"node" requis'}), 400

    if slot not in VALID_SLOTS:
        return jsonify({'error': f'"slot" invalide (hostpci0..hostpci9)'}), 400

    try:
        client._put(f'/nodes/{node}/qemu/{vmid}/config', {'delete': slot})
        logger.info(f'PCI passthrough supprimé: {slot} sur VM {vmid}@{node}')
        return jsonify({'ok': True})
    except Exception as e:
        logger.warning(f'vm_pci_remove {cid}/{vmid}/{slot}: {e}')
        return jsonify({'error': str(e)}), 500
