# -*- coding: utf-8 -*-
"""
Harmony — stratégie de migration XCP-ng → Proxmox VE.

Le XVA est téléchargé directement depuis XCP-ng via HTTP (curl depuis le nœud PVE),
extrait, puis le VHD est converti en qcow2 avant import dans Proxmox.
"""

import json
import logging
import time

from harmony.proxmox import manager as mgr
from harmony.migration.ssh_helper import run_ssh_checked, run_ssh, step

log = logging.getLogger('harmony.migration')


def run(job: dict):
    """
    Exécute la migration XCP-ng → Proxmox.

    Étapes : stop_vm, get_vm_info, export_vm, extract_disk,
             convert_disk, create_vm, import_disk, configure,
             cleanup, start_vm
    """
    src_cluster = job['source_cluster']
    dst_cluster = job['target_cluster']
    source_vmid = job['source_vmid']   # OpaqueRef XAPI de la VM
    target_vmid = int(job['target_vmid'])
    target_node = job['target_node']
    target_storage = job['target_storage']
    network_mapping = json.loads(job.get('network_mapping') or '{}')
    options = json.loads(job.get('options') or '{}')

    # Clients
    src_client = mgr.get(src_cluster)
    dst_client = mgr.get(dst_cluster)
    if src_client is None:
        raise RuntimeError(f'Cluster source introuvable: {src_cluster}')
    if dst_client is None:
        raise RuntimeError(f'Cluster destination introuvable: {dst_cluster}')

    # Credentials XCP-ng (XCPNGClient: host, username, password)
    xcpng_host = src_client.host
    xcpng_user = src_client.username
    xcpng_pass = src_client.password

    # Credentials PVE SSH (ProxmoxClient)
    pve_host = dst_client.host
    pve_user = getattr(dst_client, '_username', None) or 'root'
    pve_pass = getattr(dst_client, '_password', None)
    pve_key = getattr(dst_client, '_ssh_key', None)

    vm_info = {}
    session_ref = None

    # ── Étape 1 : arrêter la VM XCP-ng ───────────────────────────────────────

    def _stop_vm():
        nonlocal session_ref
        # S'assurer qu'on a une session
        session_ref = src_client._ensure_session()
        record = src_client._call('VM.get_record', source_vmid)
        power = record.get('power_state', 'Halted').lower()
        if power == 'running':
            src_client._call('VM.clean_shutdown', source_vmid)
            # Attendre max 60s
            for _ in range(12):
                time.sleep(5)
                r2 = src_client._call('VM.get_record', source_vmid)
                if r2.get('power_state', '').lower() in ('halted', 'stopped'):
                    return 'VM arrêtée proprement (clean_shutdown)'
            # Force
            src_client._call('VM.hard_shutdown', source_vmid)
            return 'VM arrêtée de force (hard_shutdown)'
        return f'VM déjà arrêtée ({power})'

    step(job, 'stop_vm', _stop_vm)

    # ── Étape 2 : récupérer les infos VM ──────────────────────────────────────

    def _get_vm_info():
        nonlocal session_ref
        session_ref = src_client._ensure_session()
        record = src_client._call('VM.get_record', source_vmid)
        vm_info['name'] = record.get('name_label', f'vm-{target_vmid}')
        vm_info['memory'] = int(record.get('memory_static_max', 1073741824)) // (1024 * 1024)  # → MiB
        vm_info['vcpu'] = int(record.get('VCPUs_max', 1))
        vm_info['power_state'] = record.get('power_state', 'Halted').lower()

        # Trouver les VBD (Virtual Block Devices) → VDI
        vbds = record.get('VBDs', [])
        vdi_refs = []
        for vbd_ref in vbds:
            try:
                vbd = src_client._call('VBD.get_record', vbd_ref)
                if vbd.get('type') == 'Disk':
                    vdi_refs.append(vbd.get('VDI', ''))
            except Exception:
                pass
        vm_info['vdi_refs'] = vdi_refs

        # Interfaces réseau (VIFs)
        vifs = record.get('VIFs', [])
        networks = []
        for vif_ref in vifs:
            try:
                vif = src_client._call('VIF.get_record', vif_ref)
                net_ref = vif.get('network', '')
                if net_ref:
                    net_rec = src_client._call('network.get_record', net_ref)
                    networks.append(net_rec.get('name_label', 'Pool-wide network'))
            except Exception:
                pass
        vm_info['networks'] = networks

        return (f"VM: {vm_info['name']}, "
                f"CPU={vm_info['vcpu']}, "
                f"RAM={vm_info['memory']}MiB, "
                f"VDIs={len(vdi_refs)}")

    step(job, 'get_vm_info', _get_vm_info)

    # ── Étape 3 : exporter le XVA depuis XCP-ng ───────────────────────────────

    tmp_xva = f'/tmp/vm-{target_vmid}.xva'

    def _export_vm():
        nonlocal session_ref
        session_ref = src_client._ensure_session()
        # URL d'export XVA
        export_url = (
            f'https://{xcpng_host}/export'
            f'?ref={source_vmid}'
            f'&session_id={session_ref}'
        )
        cmd = (
            f"curl -k -s -o {tmp_xva} "
            f"'{export_url}' --fail"
        )
        run_ssh_checked(pve_host, pve_user, password=pve_pass, key_path=pve_key,
                        command=cmd, timeout=7200)
        size_out = run_ssh_checked(pve_host, pve_user, password=pve_pass, key_path=pve_key,
                                   command=f'stat -c %s {tmp_xva}')
        return f'XVA téléchargé: {size_out} octets'

    step(job, 'export_vm', _export_vm)

    # ── Étape 4 : extraire les disques VHD du XVA ─────────────────────────────

    xva_dir = f'/tmp/xva_{target_vmid}'
    vhd_path = None

    def _extract_disk():
        nonlocal vhd_path
        # Créer le répertoire d'extraction
        run_ssh_checked(pve_host, pve_user, password=pve_pass, key_path=pve_key,
                        command=f'mkdir -p {xva_dir}', timeout=30)
        # Extraire l'archive TAR
        run_ssh_checked(pve_host, pve_user, password=pve_pass, key_path=pve_key,
                        command=f'tar -xf {tmp_xva} -C {xva_dir}/',
                        timeout=3600)
        # Trouver le premier chunk VHD/VDI
        find_out = run_ssh_checked(
            pve_host, pve_user, password=pve_pass, key_path=pve_key,
            command=f'find {xva_dir} -name "chunk*" | sort | head -1'
        )
        if not find_out:
            raise RuntimeError(f'Aucun chunk VHD trouvé dans {xva_dir}')
        vhd_path = find_out.strip()
        return f'Chunk VHD trouvé: {vhd_path}'

    step(job, 'extract_disk', _extract_disk)

    # ── Étape 5 : convertir VHD → qcow2 ─────────────────────────────────────

    tmp_qcow2 = f'/tmp/vm-{target_vmid}.qcow2'

    def _convert_disk():
        src_vhd = vhd_path
        if not src_vhd:
            raise RuntimeError('Chemin VHD non disponible')
        cmd = (
            f'qemu-img convert -p -f vpc -O qcow2 '
            f'{src_vhd} {tmp_qcow2}'
        )
        run_ssh_checked(pve_host, pve_user, password=pve_pass, key_path=pve_key,
                        command=cmd, timeout=3600)
        return 'Conversion VHD→qcow2 terminée'

    step(job, 'convert_disk', _convert_disk)

    # ── Étape 6 : créer la VM PVE ────────────────────────────────────────────

    def _create_vm():
        mem = vm_info.get('memory', 1024)
        cpu = vm_info.get('vcpu', 1)
        name = vm_info.get('name', f'migrated-{target_vmid}')
        dst_client._post(f'/nodes/{target_node}/qemu', {
            'vmid': target_vmid,
            'name': name,
            'memory': mem,
            'cores': cpu,
            'scsihw': 'virtio-scsi-pci',
            'ostype': 'l26',
        })
        return f'VM {target_vmid} créée (CPU={cpu}, RAM={mem}MiB)'

    step(job, 'create_vm', _create_vm)

    # ── Étape 7 : importer le disque ────────────────────────────────────────

    def _import_disk():
        cmd = (
            f'qm importdisk {target_vmid} {tmp_qcow2} '
            f'{target_storage} --format qcow2'
        )
        out = run_ssh_checked(pve_host, pve_user, password=pve_pass, key_path=pve_key,
                              command=cmd, timeout=1800)
        return out[:200] if out else 'Import disque terminé'

    step(job, 'import_disk', _import_disk)

    # ── Étape 8 : configurer boot + réseau ───────────────────────────────────

    def _configure():
        config = {
            'scsi0': f'{target_storage}:vm-{target_vmid}-disk-0',
            'bootdisk': 'scsi0',
            'boot': 'order=scsi0',
        }
        # Réseau
        networks = vm_info.get('networks', [])
        if networks:
            for idx, src_net in enumerate(networks):
                dst_bridge = network_mapping.get(src_net, 'vmbr0')
                config[f'net{idx}'] = f'virtio,bridge={dst_bridge}'
        else:
            default_bridge = list(network_mapping.values())[0] if network_mapping else 'vmbr0'
            config['net0'] = f'virtio,bridge={default_bridge}'

        dst_client._put(f'/nodes/{target_node}/qemu/{target_vmid}/config', config)
        return f'Configuré: {config}'

    step(job, 'configure', _configure)

    # ── Étape 9 : nettoyage ───────────────────────────────────────────────────

    def _cleanup():
        run_ssh_checked(pve_host, pve_user, password=pve_pass, key_path=pve_key,
                        command=(
                            f'rm -f /tmp/vm-{target_vmid}.xva '
                            f'/tmp/vm-{target_vmid}.qcow2; '
                            f'rm -rf /tmp/xva_{target_vmid}/'
                        ),
                        timeout=120)
        return 'Fichiers temporaires supprimés'

    step(job, 'cleanup', _cleanup)

    # ── Étape 10 : démarrer la VM ────────────────────────────────────────────

    def _start_vm():
        if options.get('start_after', False):
            dst_client.vm_action(target_node, 'qemu', target_vmid, 'start')
            return 'VM démarrée'
        return 'Démarrage non demandé'

    step(job, 'start_vm', _start_vm)
