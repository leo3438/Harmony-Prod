import api from './client'

export interface ProvisionResources {
  isos: Array<{ volid: string; name: string; size: number; storage: string }>
  templates: Array<{ volid: string; name: string; size: number; storage: string }>
  storages: Array<{ storage: string; type: string }>
  bridges: Array<{ iface: string; active: boolean }>
}

export interface CreateVmParams {
  vmid: number
  name: string
  memory: number
  cores: number
  disk_size: number
  storage: string
  iso: string
  bridge: string
  cpu?: string
  start_after?: boolean
}

export interface CreateLxcParams {
  vmid: number
  hostname: string
  memory: number
  swap: number
  disk: number
  storage: string
  ostemplate: string
  password: string
  bridge: string
  start_after?: boolean
}

export const getProvisionResources = (clusterId: string, node: string): Promise<ProvisionResources> =>
  api.get<ProvisionResources>(`/clusters/${clusterId}/nodes/${node}/provision-resources`).then(r => r.data)

export const createVm = (clusterId: string, node: string, params: CreateVmParams): Promise<{ upid: string }> =>
  api.post<{ upid: string }>(`/clusters/${clusterId}/nodes/${node}/qemu`, params).then(r => r.data)

export const createLxc = (clusterId: string, node: string, params: CreateLxcParams): Promise<{ upid: string }> =>
  api.post<{ upid: string }>(`/clusters/${clusterId}/nodes/${node}/lxc`, params).then(r => r.data)
