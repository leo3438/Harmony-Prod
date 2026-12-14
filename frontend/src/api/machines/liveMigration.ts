import api from '../client'
/** What Proxmox says of this target */
export interface MigrationCheck {
  allowed: boolean
  reasons: string[]
  warnings: string[]
  running: boolean
  local_disks: string[]
  local_resources: string[]
}
export async function checkMigration(clusterId: string, vmType: string, vmid: number, node: string, target: string): Promise<MigrationCheck> {
  const r = await api.get(`/clusters/${clusterId}/vms/${vmType}/${vmid}/migrate/check`, { params: { node, target } })
  return r.data
}
export async function startMigration(clusterId: string, vmType: string, vmid: number, payload: { node: string; target: string; online?: boolean; storage?: string }): Promise<{upid: string}> {
  const r = await api.post(`/clusters/${clusterId}/vms/${vmType}/${vmid}/migrate`, payload)
  return r.data
}
