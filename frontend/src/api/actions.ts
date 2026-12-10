import api from './client'

export type VmAction = 'start' | 'stop' | 'reboot' | 'suspend' | 'shutdown' | 'resume'

export interface ActionResult {
  upid: string
  status: string
}

export interface VmStatusResult {
  status: string
  name?: string
  uptime?: number
  cpu?: number
  mem?: number
  maxmem?: number
  disk?: number
  maxdisk?: number
  maxcpu?: number
  cpus?: number
}

/**
 * Lance une action de cycle de vie sur une VM ou container.
 * @param clusterId  - ID du cluster (ex: "pve-prod")
 * @param vmType     - "qemu" ou "lxc"
 * @param vmid       - VMID numérique
 * @param node       - Nom du nœud PVE (ex: "pve01")
 * @param action     - L'action à effectuer
 */
export const vmAction = (
  clusterId: string,
  vmType: 'qemu' | 'lxc',
  vmid: number,
  node: string,
  action: VmAction
): Promise<ActionResult> =>
  api.post<ActionResult>(
    `/clusters/${clusterId}/vms/${vmType}/${vmid}/action`,
    { action, node }
  ).then(r => r.data)

/**
 * Récupère le statut courant d'une VM après une action.
 */
export const getVmStatus = (
  clusterId: string,
  vmType: 'qemu' | 'lxc',
  vmid: number,
  node: string
): Promise<VmStatusResult> =>
  api.get<VmStatusResult>(
    `/clusters/${clusterId}/vms/${vmType}/${vmid}/status`,
    { params: { node } }
  ).then(r => r.data)
