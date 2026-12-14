import api from '../client'

export interface RUVm {
  vmid: number
  node: string
  name: string
  status: 'pending' | 'processing' | 'done' | 'error' | 'skipped'
  message: string
}

export interface RUSession {
  id: string
  cluster_id: string
  status: 'running' | 'cancelling' | 'done' | 'failed' | 'cancelled'
  action: 'reboot' | 'snapshot' | 'command'
  vms: RUVm[]
  started_at: string
  ended_at: string | null
}

export interface StartRollingUpdateParams {
  vm_list: { vmid: number }[]
  action: RUSession['action']
  command?: string
  max_concurrent: number
  pause_seconds: number
}

const base = (clusterId: string) => `/clusters/${clusterId}/rolling-update`

/** Latest session of the cluster, if any */
export const getLastRollingUpdate = (clusterId: string) =>
  api.get<RUSession | null>(base(clusterId)).then(r => r.data)

export const startRollingUpdate = (clusterId: string, params: StartRollingUpdateParams) =>
  api.post<RUSession>(base(clusterId), params).then(r => r.data)

export const getRollingUpdateStatus = (clusterId: string, sessionId: string) =>
  api.get<RUSession>(`${base(clusterId)}/${sessionId}/status`).then(r => r.data)

export const cancelRollingUpdate = (clusterId: string, sessionId: string) =>
  api.post<RUSession>(`${base(clusterId)}/${sessionId}/cancel`).then(r => r.data)
