# -*- coding: utf-8 -*-
"""
Harmony — stratégie de migration Proxmox VE → KVM/libvirt.

Le disque est exporté depuis PVE, transféré via scp vers l'hôte KVM,
puis un domaine libvirt est défini via virsh.
"""

import json
import logging
import time

from harmony.proxmox import manager as mgr
from harmony.migration.ssh_helper import run_ssh_checked, run_ssh, step

log = logging.getLogger('harmony.migration')

# Template XML libvirt minimal
_DOMAIN_XML = """\
<domain type='kvm'>
  <name>{name}</name>
  <memory unit='MiB'>{memory}</memory>
  <vcpu>{vcpu}</vcpu>
  <os>
    <type arch='x86_64'>hvm</type>
    <boot dev='hd'/>
  </os>
  <features>
    <acpi/>
    <apic/>
  </features>
  <devices>
    <emulator>/usr/bin/qemu-system-x86_64</emulator>
    <disk type='file' device='disk'>
      <driver name='qemu' type='qcow2'/>
      <source file='/var/lib/libvirt/images/{filename}'/>
      <target dev='vda' bus='virtio'/>
    </disk>
    <interface type='bridge'>
      <source bridge='{bridge}'/>
      <model type='virtio'/>
    </interface>
    <console type='pty'>
      <target type='serial' port='0'/>
    </console>
  </devices>
</domain>
"""


def run(job: dict):
    """
    Exécute la migration Proxmox → KVM.

    Étapes : stop_vm, get_disk_path, export_disk, transfer_disk,
             create_domain, cleanup_pve, start_vm
    """
    src_cluster = job['source_cluster']
    dst_cluster = job['target_cluster']
    source_vmid = int(job['source_vmid'])
    source_node = job['source_node']
    target_vmid = job['target_vmid']   # Peut être un nom ou un ID
    network_mapping = json.loads(job.get('network_mapping') or '{}')
    options = json.loads(job.get('options') or '{}')

    # Clients
    src_client = mgr.get(src_cluster)
    dst_client = mgr.get(dst_cluster)
    if src_client is None:
        raise RuntimeError(f'Cluster source introuvable: {src_cluster}')
    if dst_client is None:
        raise RuntimeError(f'Cluster destination introuvable: {dst_cluster}')

    # Credentials PVE SSH (ProxmoxClient)
    pve_host = src_client.host
    pve_user = getattr(src_client, '_username', None) or 'root'
    pve_pass = getattr(src_client, '_password', None)
    pve_key = getattr(src_client, '_ssh_key', None)

    # Credentials KVM destination (LibvirtClient)
    kvm_host = dst_client.host
    kvm_user = getattr(dst_client, 'username', 'root')
    kvm_pass = getattr(dst_client, 'password', None)
    kvm_key = getattr(dst_client, 'ssh_key', None)

    vm_config = {}

    # ── Étape 1 : arrêter la VM Proxmox ──────────────────────────────────────

    def _stop_vm():
        status = src_client.qemu_status(source_node, source_vmid)
        if status.get('status') == 'running':
            src_client.vm_action(source_node, 'qemu', source_vmid, 'shutdown')
            for _ in range(12):
                time.sleep(5)
                s = src_client.qemu_status(source_node, source_vmid)
                if s.get('status') != 'running':
                    return 'VM arrêtée proprement'
            src_client.vm_action(source_node, 'qemu', source_vmid, 'stop')
            return 'VM arrêtée de force'
        return f'VM déjà arrêtée ({status.get("status")})'

    step(job, 'stop_vm', _stop_vm)

    # ── Étape 2 : obtenir le chemin réel du disque ────────────────────────────

    disk_path = None

    def _get_disk_path():
        nonlocal disk_path
        cfg = src_client.qemu_config(source_node, source_vmid)
        vm_config['name'] = cfg.get('name', f'vm-{source_vmid}')
        vm_config['memory'] = cfg.get('memory', 1024)
        vm_config['cores'] = cfg.get('cores', 1)
        # Trouver le volid du premier disque scsi/virtio/ide
        volid = None
        for key in ('scsi0', 'virtio0', 'ide0', 'sata0'):
            val = cfg.get(key, '')
            if val and ',' in val:
                volid = val.split(',')[0]
                break
            elif val and val.count(':') >= 1:
                volid = val
                break
        if not volid:
            raise RuntimeError(f'Aucun disque trouvé dans la config de la VM {source_vmid}')
        vm_config['volid'] = volid
        # pvesm path pour obtenir le chemin physique
        out = run_ssh_checked(
            pve_host, pve_user, password=pve_pass, key_path=pve_key,
            command=f'pvesm path {volid}'
        )
        disk_path = out.strip()
        vm_config['disk_path'] = disk_path
        return f'Disque: {volid} → {disk_path}'

    step(job, 'get_disk_path', _get_disk_path)

    # ── Étape 3 : exporter le disque en qcow2 ────────────────────────────────

    export_file = f'/tmp/vm-{source_vmid}_export.qcow2'

    def _export_disk():
        src_disk = vm_config.get('disk_path') or disk_path
        if not src_disk:
            raise RuntimeError('Chemin disque non disponible')
        cmd = (
            f'qemu-img convert -p -f qcow2 -O qcow2 '
            f'{src_disk} {export_file}'
        )
        run_ssh_checked(pve_host, pve_user, password=pve_pass, key_path=pve_key,
                        command=cmd, timeout=3600)
        return 'Export qcow2 terminé'

    step(job, 'export_disk', _export_disk)

    # ── Étape 4 : transférer vers l'hôte KVM ─────────────────────────────────

    filename = f'vm-{source_vmid}.qcow2'
    kvm_image_path = f'/var/lib/libvirt/images/{filename}'

    def _transfer_disk():
        scp_opts = '-o StrictHostKeyChecking=accept-new -o ConnectTimeout=10'
        cmd = (
            f'scp {scp_opts} {export_file} '
            f'{kvm_user}@{kvm_host}:{kvm_image_path}'
        )
        run_ssh_checked(pve_host, pve_user, password=pve_pass, key_path=pve_key,
                        command=cmd, timeout=3600)
        return f'Disque transféré vers {kvm_host}:{kvm_image_path}'

    step(job, 'transfer_disk', _transfer_disk)

    # ── Étape 5 : définir le domaine libvirt ─────────────────────────────────

    def _create_domain():
        name = vm_config.get('name', f'migrated-{source_vmid}')
        memory = vm_config.get('memory', 1024)
        vcpu = vm_config.get('cores', 1)
        # Réseau
        # Récupérer les bridges PVE depuis la config de la VM
        default_bridge = list(network_mapping.values())[0] if network_mapping else 'virbr0'
        # Essayer de trouver net0 dans la config PVE
        cfg_net = ''
        try:
            cfg = src_client.qemu_config(source_node, source_vmid)
            net0 = cfg.get('net0', '')
            if net0 and 'bridge=' in net0:
                src_bridge = net0.split('bridge=')[1].split(',')[0]
                default_bridge = network_mapping.get(src_bridge, 'virbr0')
        except Exception:
            pass

        xml = _DOMAIN_XML.format(
            name=name,
            memory=memory,
            vcpu=vcpu,
            filename=filename,
            bridge=default_bridge,
        )
        # Écrire le XML dans un fichier temporaire sur l'hôte KVM
        xml_path = f'/tmp/vm-{source_vmid}-domain.xml'
        # Utiliser echo avec heredoc-safe via printf
        escaped_xml = xml.replace("'", "'\\''")
        cmd_write = f"printf '%s' '{escaped_xml}' > {xml_path}"
        run_ssh_checked(kvm_host, kvm_user, password=kvm_pass, key_path=kvm_key,
                        command=cmd_write, timeout=30)
        # virsh define
        run_ssh_checked(kvm_host, kvm_user, password=kvm_pass, key_path=kvm_key,
                        command=f'virsh define {xml_path}', timeout=30)
        # Nettoyer le XML temporaire
        run_ssh(kvm_host, kvm_user, password=kvm_pass, key_path=kvm_key,
                command=f'rm -f {xml_path}', timeout=10)
        return f'Domaine {name} défini sur {kvm_host}'

    step(job, 'create_domain', _create_domain)

    # ── Étape 6 : nettoyage sur PVE ──────────────────────────────────────────

    def _cleanup_pve():
        run_ssh_checked(pve_host, pve_user, password=pve_pass, key_path=pve_key,
                        command=f'rm -f /tmp/vm-{source_vmid}_export.qcow2',
                        timeout=60)
        return 'Fichiers temporaires PVE supprimés'

    step(job, 'cleanup_pve', _cleanup_pve)

    # ── Étape 7 : démarrer la VM ─────────────────────────────────────────────

    def _start_vm():
        if options.get('start_after', False):
            name = vm_config.get('name', f'migrated-{source_vmid}')
            run_ssh_checked(kvm_host, kvm_user, password=kvm_pass, key_path=kvm_key,
                            command=f'virsh start {name}', timeout=30)
            return f'VM {name} démarrée'
        return 'Démarrage non demandé'

    step(job, 'start_vm', _start_vm)
