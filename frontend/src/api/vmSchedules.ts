import api from './client'

export interface VmSchedule {
  id: string
  cluster_id: string
  node: string
  vmtype: string
  vmid: number
  action: string
  cron_expr: string
  enabled: number
  last_run: string | null
  created_at: string
}

export async function listVmSchedules(clusterId?: string, vmid?: number): Promise<VmSchedule[]> {
  try {
    const params: Record<string, string> = {}
    if (clusterId) params['cluster_id'] = clusterId
    if (vmid !== undefined) params['vmid'] = String(vmid)
    const resp = await api.get<{ schedules: VmSchedule[] }>('/vm-schedules/', { params })
    return resp.data.schedules ?? []
  } catch {
    return []
  }
}

export async function createVmSchedule(payload: Omit<VmSchedule, 'id' | 'last_run' | 'created_at'>): Promise<VmSchedule> {
  const resp = await api.post<VmSchedule>('/vm-schedules/', payload)
  return resp.data
}

export async function deleteVmSchedule(id: string): Promise<void> {
  await api.delete(`/vm-schedules/${id}`)
}

export async function toggleVmSchedule(id: string): Promise<VmSchedule> {
  const resp = await api.patch<VmSchedule>(`/vm-schedules/${id}`)
  return resp.data
}
