import api from '../client'
export async function getSdnZones(clusterId: string): Promise<{zones: any[]}> {
  const r = await api.get(`/clusters/${clusterId}/sdn/zones`)
  return r.data
}
export async function getSdnVnets(clusterId: string): Promise<{vnets: any[]}> {
  const r = await api.get(`/clusters/${clusterId}/sdn/vnets`)
  return r.data
}
export async function createVnet(clusterId: string, payload: { vnet: string; zone: string; tag?: number }): Promise<any> {
  const r = await api.post(`/clusters/${clusterId}/sdn/vnets`, payload)
  return r.data
}
export async function deleteVnet(clusterId: string, vnetId: string): Promise<any> {
  const r = await api.delete(`/clusters/${clusterId}/sdn/vnets/${vnetId}`)
  return r.data
}
