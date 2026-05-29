# -*- coding: utf-8 -*-
"""
ArmonyProx — stratégie de migration VMware → Proxmox VE.

Toutes les opérations lourdes (téléchargement VMDK, conversion, import)
s'exécutent via SSH sur le nœud PVE de destination.
"""

import json
import logging
import time

from armony.proxmox import manager as mgr
from armony.migration.ssh_helper import run_ssh_checked, step

log = logging.getLogger('armony.migration')


def run(job: dict):
    """
    Exécute la migration VMware → Proxmox.

    Étapes : stop_vm, get_vm_info, get_disk_paths, transfer_disk,
             convert_disk, create_vm, import_disk, configure_boot,
             cleanup, start_vm
    """
    src_cluster = job['source_cluster']
    dst_cluster = job['target_cluster']
    source_vmid = job['source_vmid']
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

    # Credentials VMware (VMwareClient: host, username, password)
    esxi_host = src_client.host
    esxi_user = src_client.username
    esxi_pass = src_client.password

    # Credentials PVE SSH (ProxmoxClient: host, _username, _password)
    pve_host = dst_client.host
    pve_user = getattr(dst_client, '_username', None) or 'root'
    pve_pass = getattr(dst_client, '_password', None)
    pve_key = getattr(dst_client, '_ssh_key', None)

    vm_info = {}

    # ── Étape 1 : arrêter la VM VMware ────────────────────────────────────────

    def _stop_vm():
        try:
            status = src_client.vm_status('', 'qemu', source_vmid)
            if status.get('status') in ('running', 'POWERED_ON'):
                src_client.vm_action('', 'qemu', source_vmid, 'shutdown')
                # Attendre max 60s
                for _ in range(12):
                    time.sleep(5)
                    s = src_client.vm_status('', 'qemu', source_vmid)
                    if s.get('status') in ('stopped', 'POWERED_OFF'):
                        return 'VM arrêtée proprement'
                # Force stop
                src_client.vm_action('', 'qemu', source_vmid, 'stop')
                return 'VM arrêtée de force'
        except Exception as e:
            log.warning(f'[vmware→pve] stop_vm warning: {e}')
        return 'VM déjà arrêtée ou ignorée'

    step(job, 'stop_vm', _stop_vm)

    # ── Étape 2 : récupérer la config VM ──────────────────────────────────────

    def _get_vm_info():
        # Via vSphere REST API
        details = src_client._get(f'/vcenter/vm/{source_vmid}')
        if isinstance(details, dict):
            vm_info['cpu'] = details.get('cpu', {}).get('count', 1)
            vm_info['memory'] = details.get('memory', {}).get('size_MiB', 1024)
            vm_info['name'] = details.get('name', f'vm-{target_vmid}')
            vm_info['guest_os'] = details.get('guest_OS', 'OTHER')
            # Interfaces réseau
            nics = details.get('nics', {})
            vm_info['nics'] = nics
            # Disques
            disks = details.get('disks', {})
            vm_info['disks'] = disks
        return json.dumps({k: v for k, v in vm_info.items() if k != 'nics' and k != 'disks'})

    step(job, 'get_vm_info', _get_vm_info)

    # ── Étape 3 : chemins VMDK via datastore ──────────────────────────────────

    disk_url = None

    def _get_disk_paths():
        nonlocal disk_url
        # Récupérer les datastores de la VM
        storage_info = src_client._get(f'/vcenter/vm/{source_vmid}/hardware/disk')
        if isinstance(storage_info, list) and storage_info:
            first_disk = storage_info[0]
            backing = first_disk.get('value', {}).get('backing', {})
            vmdk_path = backing.get('vmdk_file', '')
            ds_name = backing.get('datastore', '')
            # Construire l'URL HTTP pour télécharger depuis ESXi
            # Format: /vmfs/volumes/datastore/vm/vm.vmdk
            if vmdk_path:
                # Extraire le nom relatif
                clean_path = vmdk_path.lstrip('[').replace('] ', '/', 1)
                disk_url = (
                    f'https://{esxi_host}/folder/{clean_path}'
                    f'?dcPath=ha-datacenter&dsName={ds_name}'
                )
                vm_info['disk_url'] = disk_url
                return f'URL disque: {disk_url}'
        # Fallback: tenter de lister les fichiers de la VM
        vm_info['disk_url'] = ''
        return 'Chemin disque non trouvé via API — utiliser méthode SSH'

    step(job, 'get_disk_paths', _get_disk_paths)

    # ── Étape 4 : télécharger le VMDK sur le nœud PVE ────────────────────────

    tmp_vmdk = f'/tmp/vm-{target_vmid}.vmdk'
    tmp_qcow2 = f'/tmp/vm-{target_vmid}.qcow2'

    def _transfer_disk():
        url = vm_info.get('disk_url', '')
        if not url:
            raise RuntimeError('URL du disque VMDK non disponible')
        # curl depuis le nœud PVE vers ESXi
        cmd = (
            f"curl -k -s -u '{esxi_user}:{esxi_pass}' "
            f"'{url}' -o {tmp_vmdk} --fail"
        )
        run_ssh_checked(pve_host, pve_user, password=pve_pass, key_path=pve_key,
                        command=cmd, timeout=3600)
        # Vérifier que le fichier existe et a une taille > 0
        size_out = run_ssh_checked(pve_host, pve_user, password=pve_pass, key_path=pve_key,
                                   command=f'stat -c %s {tmp_vmdk}')
        return f'VMDK téléchargé: {size_out} octets'

    step(job, 'transfer_disk', _transfer_disk)

    # ── Étape 5 : convertir VMDK → qcow2 ──────────────────────────────────────

    def _convert_disk():
        cmd = (
            f'qemu-img convert -p -f vmdk -O qcow2 '
            f'{tmp_vmdk} {tmp_qcow2}'
        )
        run_ssh_checked(pve_host, pve_user, password=pve_pass, key_path=pve_key,
                        command=cmd, timeout=3600)
        return 'Conversion VMDK→qcow2 terminée'

    step(job, 'convert_disk', _convert_disk)

    # ── Étape 6 : créer la VM sur PVE (sans disque) ───────────────────────────

    def _create_vm():
        mem = vm_info.get('memory', 1024)
        cpu = vm_info.get('cpu', 1)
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

    # ── Étape 7 : importer le disque dans PVE ────────────────────────────────

    def _import_disk():
        cmd = f'qm importdisk {target_vmid} {tmp_qcow2} {target_storage} --format qcow2'
        out = run_ssh_checked(pve_host, pve_user, password=pve_pass, key_path=pve_key,
                              command=cmd, timeout=1800)
        return out[:200] if out else 'Import disque terminé'

    step(job, 'import_disk', _import_disk)

    # ── Étape 8 : configurer boot + réseau ────────────────────────────────────

    def _configure_boot():
        # Attacher le disque importé
        disk_key = f'scsi0'
        disk_val = f'{target_storage}:vm-{target_vmid}-disk-0'
        config = {
            disk_key: disk_val,
            'bootdisk': 'scsi0',
            'boot': 'order=scsi0',
        }
        # Réseau — appliquer le network_mapping
        nics = vm_info.get('nics', {})
        nic_idx = 0
        for nic_key, nic_val in (nics.items() if isinstance(nics, dict) else []):
            backing = nic_val.get('value', {}).get('backing', {}) if isinstance(nic_val, dict) else {}
            src_net = backing.get('network', 'VM Network')
            dst_bridge = network_mapping.get(src_net, 'vmbr0')
            config[f'net{nic_idx}'] = f'virtio,bridge={dst_bridge}'
            nic_idx += 1
        if nic_idx == 0:
            # Au moins une interface par défaut
            default_bridge = list(network_mapping.values())[0] if network_mapping else 'vmbr0'
            config['net0'] = f'virtio,bridge={default_bridge}'

        dst_client._put(f'/nodes/{target_node}/qemu/{target_vmid}/config', config)
        return f'Boot et réseau configurés: {config}'

    step(job, 'configure_boot', _configure_boot)

    # ── Étape 9 : nettoyage ───────────────────────────────────────────────────

    def _cleanup():
        run_ssh_checked(pve_host, pve_user, password=pve_pass, key_path=pve_key,
                        command=f'rm -f /tmp/vm-{target_vmid}.vmdk /tmp/vm-{target_vmid}.qcow2',
                        timeout=60)
        return 'Fichiers temporaires supprimés'

    step(job, 'cleanup', _cleanup)

    # ── Étape 10 : démarrer la VM (optionnel) ────────────────────────────────

    def _start_vm():
        if options.get('start_after', False):
            dst_client.vm_action(target_node, 'qemu', target_vmid, 'start')
            return 'VM démarrée'
        return 'Démarrage non demandé'

    step(job, 'start_vm', _start_vm)
