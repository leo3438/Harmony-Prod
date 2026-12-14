import api from '../client'

interface Image { volid: string; name: string; size: number; storage: string }

export interface ProvisionResources {
  isos: Image[]
  templates: Image[]
  storages: { storage: string; type: string; content: string; avail?: number }[]
  bridges: { iface: string; active: boolean }[]
  next_vmid: number
  /** What could not be read */
  errors: string[]
}

export interface CreateParams {
  type: 'qemu' | 'lxc'
  node: string
  vmid: number
  name: string
  memory: number
  cores: number
  disk: number
  storage: string
  image: string
  bridge: string
  vlan?: number
  start: boolean
  // Containers only
  password?: string
  ip?: string
  gateway?: string
}

// Reading every storage of a node takes time
const SLOW = { timeout: 60_000 }

export const getProvisionResources = (clusterId: string, node: string) =>
  api.get<ProvisionResources>(`/clusters/${clusterId}/provision/resources`, { params: { node }, ...SLOW }).then(r => r.data)

export const createMachine = (clusterId: string, params: CreateParams) =>
  api.post<{ upid: string }>(`/clusters/${clusterId}/provision`, params, SLOW).then(r => r.data)
