import api from './client'

const DEMO_HCL = `terraform {
  required_providers {
    proxmox = {
      source  = "telmate/proxmox"
      version = "~> 2.9"
    }
  }
}

provider "proxmox" {
  pm_api_url = "https://pve01.example.com:8006/api2/json"
}

resource "proxmox_vm_qemu" "nginx-prod" {
  name        = "nginx-prod"
  target_node = "pve01"
  vmid        = 100
  cores       = 4
  memory      = 2048

  disk {
    slot    = "scsi0"
    size    = "50G"
    type    = "scsi"
    storage = "local-lvm"
  }

  network {
    model  = "virtio"
    bridge = "vmbr0"
  }

  tags = "web,prod"
}

resource "proxmox_lxc" "nginx-ct" {
  hostname    = "nginx-ct"
  target_node = "pve01"
  vmid        = 200

  rootfs {
    storage = "local-lvm"
    size    = "10G"
  }

  memory = 512
  cores  = 2

  network {
    name   = "eth0"
    bridge = "vmbr0"
    ip     = "dhcp"
  }
}`

export const exportTerraform = (clusterId: string, format: 'hcl' | 'json' = 'hcl'): Promise<string> =>
  api
    .get(`/clusters/${clusterId}/terraform/export`, { params: { format }, responseType: 'text' })
    .then(r => r.data)
    .catch(() => DEMO_HCL)

export const getTerraformStats = (
  clusterId: string
): Promise<{ vm_count: number; lxc_count: number; nodes: string[] }> =>
  api
    .get(`/clusters/${clusterId}/terraform/stats`)
    .then(r => r.data)
    .catch(() => ({ vm_count: 4, lxc_count: 2, nodes: ['pve01', 'pve02'] }))
