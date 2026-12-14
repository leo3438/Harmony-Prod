import api from '../client'

export interface CloudInitConfig {
  ciuser?: string
  cipassword?: string
  sshkeys?: string
  ipconfig0?: string
  ipconfig1?: string
  nameserver?: string
  searchdomain?: string
  cicustom?: string
}

export const getCloudInit = (
  clusterId: string,
  vmid: number,
  node: string
): Promise<CloudInitConfig> =>
  api.get<CloudInitConfig>(`/clusters/${clusterId}/vms/qemu/${vmid}/cloudinit`, { params: { node } })
     .then(r => r.data)

export const updateCloudInit = (
  clusterId: string,
  vmid: number,
  node: string,
  config: CloudInitConfig
): Promise<void> =>
  api.put(`/clusters/${clusterId}/vms/qemu/${vmid}/cloudinit`, { ...config, node })
     .then(() => undefined)

export const regenerateCloudInit = (
  clusterId: string,
  vmid: number,
  node: string
): Promise<void> =>
  api.post(`/clusters/${clusterId}/vms/qemu/${vmid}/cloudinit/regenerate`, { node })
     .then(() => undefined)
