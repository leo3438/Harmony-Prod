import api from '../client'
import type { PreflightResult, MigrationJob, StorageInfo } from '../types'

export interface PreflightParams {
  src_cluster: string
  src_node: string
  vm_type: string
  vmid: number
  dst_cluster: string
  dst_node: string
  dst_storage: string
  dst_bridge: string
}

export interface StartMigrationParams extends PreflightParams {
  dst_vmid?: number
  online?: boolean
  /** MiB/s */
  bwlimit?: number
  delete_source?: boolean
}

export interface TargetOptions {
  nodes: string[]
  storages?: StorageInfo[]
  bridges?: string[]
}

export const preflight = (params: PreflightParams) =>
  api.post<PreflightResult>('/migration/preflight', params).then(r => r.data)

export const startMigration = (params: StartMigrationParams) =>
  api.post<{ job_id: string; status: string }>('/migration/start', params).then(r => r.data)

export const getJobStatus = (jobId: string) =>
  api.get<MigrationJob>(`/migration/${jobId}/status`).then(r => r.data)

export const listJobs = () =>
  api.get<MigrationJob[]>('/migration/jobs').then(r => r.data)

export const getTargetOptions = (clusterId: string, node?: string) =>
  api.get<TargetOptions>('/migration/target-options', {
    params: { cluster_id: clusterId, node },
  }).then(r => r.data)
