import api from '../client'

export interface RestorableBackup {
  volid: string
  vmid: number
  vm_name: string
  /** null: unknown archive, cannot be restored from Harmony */
  vm_type: 'qemu' | 'lxc' | null
  node: string
  shared: boolean
  created_at: string
  size_bytes: number
}

export interface RestoreTargets {
  nodes: { node: string; storages: { storage: string; content: string; avail?: number }[] }[]
  vms: { vmid: number; name: string; type: string; status: string; node: string }[]
}

export interface RestoreParams {
  cluster_id: string
  volid: string
  vmid: number
  node: string
  storage: string
  start: boolean
  overwrite: boolean
}

// Reading every storage of a cluster takes time
const SLOW = { timeout: 60_000 }

export const getRestorableBackups = (clusterId: string) =>
  api.get<{ backups: RestorableBackup[]; errors: string[] }>('/restore/backups', { params: { cluster_id: clusterId }, ...SLOW }).then(r => r.data)

export const getRestoreTargets = (clusterId: string) =>
  api.get<RestoreTargets>('/restore/targets', { params: { cluster_id: clusterId }, ...SLOW }).then(r => r.data)

export const startRestore = (params: RestoreParams) =>
  api.post<{ upid: string }>('/restore/execute', params, SLOW).then(r => r.data)
