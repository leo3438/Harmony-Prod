import api from './client'

export interface RUVm {
  vmid: number
  node: string
  name: string
  status: string
}

export interface RUSession {
  id: string
  cluster_id: string
  status: string
  action: string
  vms: RUVm[]
  current_idx: number
  started_at: string
  ended_at?: string
  error?: string
}

export interface StartRollingUpdateParams {
  vm_list: { vmid: number; node: string; name: string }[]
  action: 'reboot' | 'snapshot' | 'command'
  command?: string
  max_concurrent: number
  pause_seconds: number
}

export async function startRollingUpdate(
  clusterId: string,
  params: StartRollingUpdateParams
): Promise<RUSession> {
  const r = await api.post(`/api/clusters/${clusterId}/rolling-update`, params)
  return r.data as RUSession
}

export async function getRollingUpdateStatus(
  clusterId: string,
  sessionId: string
): Promise<RUSession> {
  const r = await api.get(`/api/clusters/${clusterId}/rolling-update/${sessionId}/status`)
  return r.data as RUSession
}

export async function cancelRollingUpdate(
  clusterId: string,
  sessionId: string
): Promise<void> {
  await api.post(`/api/clusters/${clusterId}/rolling-update/${sessionId}/cancel`)
}
