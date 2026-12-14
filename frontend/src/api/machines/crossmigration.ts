import api from '../client'

export type MigrationStatus = 'pending' | 'running' | 'done' | 'error'
export type StepStatus = 'pending' | 'running' | 'done' | 'error'

export interface MigrationStep {
  name: string
  status: StepStatus
  message: string
  created_at: string
  updated_at: string
}

export interface CrossMigrationJob {
  id: string
  status: MigrationStatus
  source_cluster: string
  source_vmid: string
  source_node: string
  source_type: string
  target_cluster: string
  target_vmid: number
  target_node: string
  target_storage: string
  strategy: string
  network_mapping: Record<string, string>
  options: Record<string, unknown>
  steps: MigrationStep[]
  error?: string
  created_at: string
  updated_at: string
}

export type CreateMigrationPayload = {
  source_cluster: string
  source_vmid: string
  source_node: string
  source_type: string
  target_cluster: string
  target_vmid: number
  target_node: string
  target_storage: string
  network_mapping: Record<string, string>
  options: { start_after: boolean }
}

export const listMigrationJobs = (): Promise<CrossMigrationJob[]> =>
  api.get('/cross-migrations').then(r => r.data.jobs ?? r.data)

export const createMigrationJob = (payload: CreateMigrationPayload): Promise<CrossMigrationJob> =>
  api.post('/cross-migrations', payload).then(r => r.data)

export const getMigrationJob = (id: string): Promise<CrossMigrationJob> =>
  api.get(`/cross-migrations/${id}`).then(r => r.data)

export const deleteMigrationJob = (id: string): Promise<void> =>
  api.delete(`/cross-migrations/${id}`).then(() => undefined)
