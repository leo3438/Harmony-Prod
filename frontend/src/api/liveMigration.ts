import api from './client'
export async function checkMigration(clusterId: string, vmType: string, vmid: number, node: string, target: string): Promise<any> {
  const r = await api.get(`/api/clusters/${clusterId}/vms/${vmType}/${vmid}/migrate/check`, { params: { node, target } })
  return r.data
}
export async function startMigration(clusterId: string, vmType: string, vmid: number, payload: { node: string; target: string; online?: boolean; storage?: string }): Promise<{upid: string}> {
  const r = await api.post(`/api/clusters/${clusterId}/vms/${vmType}/${vmid}/migrate`, payload)
  return r.data
}
