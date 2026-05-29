import api from './client'
export async function getVncTicket(clusterId: string, vmType: string, vmid: number, node: string): Promise<{url: string; ticket?: string}> {
  const r = await api.get(`/api/clusters/${clusterId}/vms/${vmType}/${vmid}/vnc`, { params: { node } })
  return r.data
}
