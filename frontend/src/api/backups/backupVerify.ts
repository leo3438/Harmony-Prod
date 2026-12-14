import api from '../client'

export type VerifyStatus = 'unverified' | 'running' | 'ok' | 'corrupt' | 'failed'

export interface VerifiedBackup {
  cluster_id: string
  cluster_name: string
  node: string
  volid: string
  vmid: number | null
  vm_name: string
  size_bytes: number
  created_at: string
  status: VerifyStatus
  message: string
  verified_at: string | null
  duration_s: number | null
  /** False when Harmony cannot check this archive itself */
  verifiable: boolean
}

export interface VerifyResults {
  backups: VerifiedBackup[]
  errors: { cluster: string; message: string }[]
}

export const getVerifyResults = () =>
  // Reads every backup storage of every cluster
  api.get<VerifyResults>('/backup-verify/results', { timeout: 60_000 }).then(r => r.data)

export const startVerify = (b: Pick<VerifiedBackup, 'cluster_id' | 'volid'>) =>
  api.post('/backup-verify/verify', { cluster_id: b.cluster_id, volid: b.volid }, { timeout: 60_000 })
