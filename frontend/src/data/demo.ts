import type { Vm } from '../api/types'

/** VMs de démonstration — utilisées quand le backend est absent. */
export const DEMO_VMS: Vm[] = [
  { vmid: 100, name: 'nginx-prod',    type: 'qemu', status: 'running', node: 'pve01', cluster_id: 'pve-prod',   cpu: 0.12, maxcpu: 4,  mem: 512e6,  maxmem: 2e9,   disk: 10e9, maxdisk: 50e9,  uptime: 86400*3,  tags: 'web,prod' },
  { vmid: 101, name: 'postgres-db',   type: 'qemu', status: 'running', node: 'pve01', cluster_id: 'pve-prod',   cpu: 0.45, maxcpu: 8,  mem: 4e9,    maxmem: 16e9,  disk: 80e9, maxdisk: 200e9, uptime: 86400*14 },
  { vmid: 102, name: 'k8s-master',    type: 'qemu', status: 'running', node: 'pve02', cluster_id: 'pve-prod',   cpu: 0.22, maxcpu: 4,  mem: 2e9,    maxmem: 8e9,   disk: 30e9, maxdisk: 100e9, uptime: 86400*7 },
  { vmid: 103, name: 'k8s-worker-01', type: 'qemu', status: 'running', node: 'pve02', cluster_id: 'pve-prod',   cpu: 0.67, maxcpu: 16, mem: 12e9,   maxmem: 32e9,  disk: 50e9, maxdisk: 200e9, uptime: 86400*7 },
  { vmid: 200, name: 'nginx-ct',      type: 'lxc',  status: 'running', node: 'pve01', cluster_id: 'pve-prod',   cpu: 0.05, maxcpu: 2,  mem: 256e6,  maxmem: 512e6, disk: 5e9,  maxdisk: 20e9,  uptime: 86400*2 },
  { vmid: 201, name: 'backup-agent',  type: 'lxc',  status: 'stopped', node: 'pve03', cluster_id: 'pve-prod',   cpu: 0,    maxcpu: 1,  mem: 0,      maxmem: 512e6, disk: 2e9,  maxdisk: 10e9,  uptime: 0 },
  { vmid: 300, name: 'dev-ubuntu',    type: 'qemu', status: 'running', node: 'pve01', cluster_id: 'pve-dev',    cpu: 0.08, maxcpu: 2,  mem: 1e9,    maxmem: 4e9,   disk: 20e9, maxdisk: 80e9,  uptime: 3600 },
  { vmid: 301, name: 'test-ct',       type: 'lxc',  status: 'stopped', node: 'pve01', cluster_id: 'pve-dev',    cpu: 0,    maxcpu: 2,  mem: 0,      maxmem: 1e9,   disk: 5e9,  maxdisk: 30e9,  uptime: 0 },
]

/** Retourne les VMs démo filtrées par cluster, ou toutes si pas de filtre. */
export const demoVmsFor = (clusterId?: string): Vm[] =>
  clusterId ? DEMO_VMS.filter(v => v.cluster_id === clusterId) : DEMO_VMS
