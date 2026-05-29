import api from './client'

export interface BackupPolicy {
  id: string
  name: string
  cluster_id: string
  storage: string
  retention_days: number
  compress: string
  created_at: string
}

export interface CreatePolicyParams {
  name: string
  cluster_id: string
  storage: string
  retention_days: number
  compress?: string
}

export const listPolicies = (): Promise<BackupPolicy[]> =>
  api.get<BackupPolicy[]>('/backup-policies').then(r => r.data)

export const createPolicy = (params: CreatePolicyParams): Promise<BackupPolicy> =>
  api.post<BackupPolicy>('/backup-policies', params).then(r => r.data)

export const deletePolicy = (id: string): Promise<void> =>
  api.delete(`/backup-policies/${id}`).then(() => undefined)

export const applyPolicy = (id: string, vmids: number[]): Promise<{ upid: string }> =>
  api.post<{ upid: string }>(`/backup-policies/${id}/apply`, { vmids }).then(r => r.data)
