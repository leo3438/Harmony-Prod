# -*- coding: utf-8 -*-
"""
ArmonyProx — stratégie de migration KVM/libvirt → Proxmox VE.

Les disques sont copiés via SSH (scp) depuis l'hôte KVM vers le nœud PVE,
puis importés dans Proxmox via qm importdisk.
"""

import json
import logging
import time

from armony.proxmox import manager as mgr
from armony.migration.ssh_helper import run_ssh_checked, run_ssh, step

log = logging.getLogger('armony.migration')


def run(job: dict):
    """
    Exécute la migration KVM → Proxmox.

    Étapes : stop_vm, get_disk_info, get_vm_config, transfer_disk,
             convert_disk, create_vm, import_disk, configure,
             cleanup, start_vm
    """
    src_cluster = job['source_cluster']
    dst_cluster = job['target_cluster']
    source_vmid = job['source_vmid']      # Nom du domaine virsh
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

    # Credentials KVM source (LibvirtClient: host, username, password, ssh_key)
    kvm_host = src_client.host
    kvm_user = getattr(src_client, 'username', 'root')
    kvm_pass = getattr(src_client, 'password', None)
    kvm_key = getattr(src_client, 'ssh_key', None)

    # Credentials PVE destination (ProxmoxClient: host, _username, _password)
    pve_host = dst_client.host
    pve_user = getattr(dst_client, '_username', None) or 'root'
    pve_pass = getattr(dst_client, '_password', None)
    pve_key = getattr(dst_client, '_ssh_key', None)

    vm_config = {}

    # ── Étape 1 : arrêter la VM KVM ───────────────────────────────────────────

    def _stop_vm():
        # Vérifier l'état
        out, err, rc = run_ssh(kvm_host, kvm_user, password=kvm_pass, key_path=kvm_key,
                               command=f'virsh domstate {source_vmid}')
        state = out.strip().lower()
        if 'running' in state or 'idle' in state:
            run_ssh(kvm_host, kvm_user, password=kvm_pass, key_path=kvm_key,
                    command=f'virsh shutdown {source_vmid}')
            # Attendre max 60s
            for _ in range(12):
                time.sleep(5)
                out2, _, _ = run_ssh(kvm_host, kvm_user, password=kvm_pass, key_path=kvm_key,
                                     command=f'virsh domstate {source_vmid}')
                if 'shut off' in out2.lower() or 'stopped' in out2.lower():
                    return 'VM arrêtée proprement (shutdown)'
            # Force destroy
            run_ssh(kvm_host, kvm_user, password=kvm_pass, key_path=kvm_key,
                    command=f'virsh destroy {source_vmid}')
            return 'VM arrêtée de force (destroy)'
        return f'VM déjà arrêtée ({state})'

    step(job, 'stop_vm', _stop_vm)

    # ── Étape 2 : obtenir le chemin du/des disque(s) ──────────────────────────

    disk_path = None

    def _get_disk_info():
        nonlocal disk_path
        out = run_ssh_checked(
            kvm_host, kvm_user, password=kvm_pass, key_path=kvm_key,
            command=f'virsh domblklist {source_vmid} --details'
        )
        # Format: Type  Device  Target  Source
        lines = out.splitlines()
        for line in lines:
            line = line.strip()
            if not line or line.startswith('Type'):
                continue
            parts = line.split()
            if len(parts) >= 4 and parts[0] in ('file', 'block'):
                candidate = parts[3]
                # Prendre le premier disque qui ressemble à une image
                if candidate and candidate != '-' and not candidate.endswith('.iso'):
                    disk_path = candidate
                    vm_config['disk_path'] = disk_path
                    return f'Disque trouvé: {disk_path}'
        raise RuntimeError(f'Aucun disque trouvé pour {source_vmid}')

    step(job, 'get_disk_info', _get_disk_info)

    # ── Étape 3 : récupérer la config XML (CPU, RAM, réseau) ─────────────────

    def _get_vm_config():
        xml_out = run_ssh_checked(
            kvm_host, kvm_user, password=kvm_pass, key_path=kvm_key,
            command=f'virsh dumpxml {source_vmid}'
        )
        # Parsing XML minimal (pas besoin de lxml, on utilise stdlib)
        import xml.etree.ElementTree as ET
        try:
            root = ET.fromstring(xml_out)
            # CPU
            vcpu_el = root.find('vcpu')
            vm_config['cpu'] = int(vcpu_el.text) if vcpu_el is not None else 1
            # RAM (en KiB par défaut)
            mem_el = root.find('memory')
            if mem_el is not None:
                mem_val = int(mem_el.text)
                mem_unit = mem_el.get('unit', 'KiB').lower()
                if mem_unit in ('kib', 'k'):
                    vm_config['memory'] = mem_val // 1024  # → MiB
                elif mem_unit in ('mib', 'm'):
                    vm_config['memory'] = mem_val
                elif mem_unit in ('gib', 'g'):
                    vm_config['memory'] = mem_val * 1024
                else:
                    vm_config['memory'] = mem_val // 1024
            else:
                vm_config['memory'] = 1024
            # Nom
            name_el = root.find('name')
            vm_config['name'] = name_el.text if name_el is not None else source_vmid
            # Interfaces réseau
            ifaces = []
            for iface in root.findall('.//interface'):
                src_el = iface.find('source')
                if src_el is not None:
                    ifaces.append(src_el.get('bridge') or src_el.get('network', 'default'))
            vm_config['interfaces'] = ifaces
        except Exception as e:
            log.warning(f'[kvm→pve] Parsing XML échoué: {e} — utilisation des valeurs par défaut')
            vm_config.setdefault('cpu', 1)
            vm_config.setdefault('memory', 1024)
            vm_config.setdefault('name', source_vmid)
            vm_config.setdefault('interfaces', [])
        return (f"Config: cpu={vm_config.get('cpu')}, "
                f"mem={vm_config.get('memory')}MiB, "
                f"ifaces={vm_config.get('interfaces')}")

    step(job, 'get_vm_config', _get_vm_config)

    # ── Étape 4 : transférer le disque KVM → nœud PVE ────────────────────────

    tmp_qcow2 = f'/tmp/vm-{target_vmid}.qcow2'
    tmp_qcow2_compressed = f'/tmp/vm-{target_vmid}_c.qcow2'

    def _transfer_disk():
        src_disk = vm_config.get('disk_path') or disk_path
        if not src_disk:
            raise RuntimeError('Chemin du disque source non disponible')
        # scp depuis le nœud PVE vers l'hôte KVM
        # Note: Le nœud PVE doit avoir accès SSH à l'hôte KVM (clé SSH ou StrictHostKeyChecking=no)
        scp_opts = '-o StrictHostKeyChecking=no -o ConnectTimeout=10'
        cmd = f'scp {scp_opts} {kvm_user}@{kvm_host}:{src_disk} {tmp_qcow2}'
        run_ssh_checked(pve_host, pve_user, password=pve_pass, key_path=pve_key,
                        command=cmd, timeout=3600)
        size_out = run_ssh_checked(pve_host, pve_user, password=pve_pass, key_path=pve_key,
                                   command=f'stat -c %s {tmp_qcow2}')
        return f'Disque transféré: {size_out} octets'

    step(job, 'transfer_disk', _transfer_disk)

    # ── Étape 5 : conversion/compression (optionnel) ─────────────────────────

    def _convert_disk():
        # Compression qcow2 → qcow2 (utile pour réduire la taille)
        cmd = (
            f'qemu-img convert -p -f qcow2 -O qcow2 -c '
            f'{tmp_qcow2} {tmp_qcow2_compressed}'
        )
        run_ssh_checked(pve_host, pve_user, password=pve_pass, key_path=pve_key,
                        command=cmd, timeout=3600)
        return 'Compression qcow2 terminée'

    step(job, 'convert_disk', _convert_disk)

    # ── Étape 6 : créer la VM PVE ────────────────────────────────────────────

    def _create_vm():
        mem = vm_config.get('memory', 1024)
        cpu = vm_config.get('cpu', 1)
        name = vm_config.get('name', f'migrated-{target_vmid}')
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
        # Utiliser le fichier compressé
        cmd = (
            f'qm importdisk {target_vmid} {tmp_qcow2_compressed} '
            f'{target_storage} --format qcow2'
        )
        out = run_ssh_checked(pve_host, pve_user, password=pve_pass, key_path=pve_key,
                              command=cmd, timeout=1800)
        return out[:200] if out else 'Import disque terminé'

    step(job, 'import_disk', _import_disk)

    # ── Étape 8 : configurer réseau + boot ───────────────────────────────────

    def _configure():
        config = {
            'scsi0': f'{target_storage}:vm-{target_vmid}-disk-0',
            'bootdisk': 'scsi0',
            'boot': 'order=scsi0',
        }
        # Réseau
        interfaces = vm_config.get('interfaces', [])
        if interfaces:
            for idx, src_bridge in enumerate(interfaces):
                dst_bridge = network_mapping.get(src_bridge, 'vmbr0')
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
                        command=f'rm -f /tmp/vm-{target_vmid}.qcow2 /tmp/vm-{target_vmid}_c.qcow2',
                        timeout=60)
        return 'Fichiers temporaires supprimés'

    step(job, 'cleanup', _cleanup)

    # ── Étape 10 : démarrer la VM ────────────────────────────────────────────

    def _start_vm():
        if options.get('start_after', False):
            dst_client.vm_action(target_node, 'qemu', target_vmid, 'start')
            return 'VM démarrée'
        return 'Démarrage non demandé'

    step(job, 'start_vm', _start_vm)
