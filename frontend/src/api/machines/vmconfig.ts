import api from '../client'

export interface VmConfigUpdate {
  node:         string
  // QEMU
  name?:        string
  cores?:       number
  memory?:      number
  balloon?:     number
  description?: string
  onboot?:      number
  // LXC
  hostname?:    string
  swap?:        number
}

export const fetchVmConfig = (
  clusterId: string, vmType: string, vmid: number, node: string
): Promise<Record<string, unknown>> =>
  api.get<{ config: Record<string, unknown> }>(
    `/clusters/${clusterId}/vms/${vmType}/${vmid}/config`, { params: { node } }
  ).then(r => r.data.config ?? {})

export const updateVmConfig = (
  clusterId: string, vmType: string, vmid: number, updates: VmConfigUpdate
): Promise<void> =>
  api.put(`/clusters/${clusterId}/vms/${vmType}/${vmid}/config`, updates)
     .then(() => undefined)
