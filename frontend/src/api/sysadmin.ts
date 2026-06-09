import api from './client'

// ── SLA ──────────────────────────────────────────────────────────────────────
export interface SlaEntry {
  cluster_id: string; vmid: number; vm_name: string
  uptime_pct: number; downtime_min: number; incidents: number; last_down: string | null
}
export const getSlaOverview = (clusterId?: string, days = 30) =>
  api.get<SlaEntry[]>('/sla', { params: { cluster_id: clusterId, days } }).then(r => r.data)

// ── Patch Manager ─────────────────────────────────────────────────────────────
export interface PatchPackage { package: string; current: string; available: string; severity: 'security'|'bugfix'|'feature' }
export interface NodePatchStatus { node: string; packages: PatchPackage[]; scanned_at: string | null }
export const getPatchStatus = (clusterId: string) =>
  api.get<{ nodes: NodePatchStatus[] }>(`/patch/${clusterId}`).then(r => r.data)
export const scanNode = (clusterId: string, node: string) =>
  api.post(`/patch/${clusterId}/${node}/scan`).then(r => r.data)

// ── SSL Certs ─────────────────────────────────────────────────────────────────
export interface SslCert {
  id: string; name: string; domain: string; cluster_id: string; vmid: number; vm_name: string
  issuer: string; expires_at: string; auto_renew: boolean; notes: string; created_at: string
}
export const listSslCerts = () => api.get<SslCert[]>('/ssl-certs').then(r => r.data)
export const createSslCert = (data: Partial<SslCert>) => api.post<SslCert>('/ssl-certs', data).then(r => r.data)
export const updateSslCert = (id: string, data: Partial<SslCert>) => api.put<SslCert>(`/ssl-certs/${id}`, data).then(r => r.data)
export const deleteSslCert = (id: string) => api.delete(`/ssl-certs/${id}`).then(r => r.data)

// ── Config Drift ──────────────────────────────────────────────────────────────
export interface ConfigSnapshot {
  id: string; cluster_id: string; vmid: number; vm_name: string
  config_data: string; diff: string; has_drift: boolean; taken_at: string
}
export const listConfigSnapshots = (clusterId?: string) =>
  api.get<ConfigSnapshot[]>('/config-drift/snapshots', { params: { cluster_id: clusterId } }).then(r => r.data)
export const createConfigSnapshot = (clusterId?: string) =>
  api.post<ConfigSnapshot>('/config-drift/snapshots', { cluster_id: clusterId }).then(r => r.data)
export const deleteConfigSnapshot = (id: string) => api.delete(`/config-drift/snapshots/${id}`).then(r => r.data)

// ── SSH Keys ──────────────────────────────────────────────────────────────────
export interface SshKey {
  id: string; name: string; fingerprint: string; public_key: string
  cluster_id: string; vmid: number; vm_name: string; username: string; notes: string; created_at: string
}
export const listSshKeys = () => api.get<SshKey[]>('/ssh-keys').then(r => r.data)
export const createSshKey = (data: Partial<SshKey>) => api.post<SshKey>('/ssh-keys', data).then(r => r.data)
export const updateSshKey = (id: string, data: Partial<SshKey>) => api.put<SshKey>(`/ssh-keys/${id}`, data).then(r => r.data)
export const deleteSshKey = (id: string) => api.delete(`/ssh-keys/${id}`).then(r => r.data)

// ── Runbooks ──────────────────────────────────────────────────────────────────
export interface Runbook {
  id: string; title: string; description: string; category: string
  content: string; tags: string; created_at: string; updated_at: string
}
export const listRunbooks = () => api.get<Runbook[]>('/runbooks').then(r => r.data)
export const getRunbook = (id: string) => api.get<Runbook>(`/runbooks/${id}`).then(r => r.data)
export const createRunbook = (data: Partial<Runbook>) => api.post<Runbook>('/runbooks', data).then(r => r.data)
export const updateRunbook = (id: string, data: Partial<Runbook>) => api.put<Runbook>(`/runbooks/${id}`, data).then(r => r.data)
export const deleteRunbook = (id: string) => api.delete(`/runbooks/${id}`).then(r => r.data)

// ── DR Plans ──────────────────────────────────────────────────────────────────
export interface DrPlan {
  id: string; name: string; description: string
  rto_minutes: number; rpo_minutes: number; priority: string
  steps: string; vm_names: string; responsible: string
  last_tested: string | null; test_result: 'pass'|'fail'|null; created_at: string
}
export const listDrPlans = () => api.get<DrPlan[]>('/dr-plans').then(r => r.data)
export const getDrPlan = (id: string) => api.get<DrPlan>(`/dr-plans/${id}`).then(r => r.data)
export const createDrPlan = (data: Partial<DrPlan>) => api.post<DrPlan>('/dr-plans', data).then(r => r.data)
export const updateDrPlan = (id: string, data: Partial<DrPlan>) => api.put<DrPlan>(`/dr-plans/${id}`, data).then(r => r.data)
export const testDrPlan = (id: string) => api.post(`/dr-plans/${id}/test`).then(r => r.data)
export const deleteDrPlan = (id: string) => api.delete(`/dr-plans/${id}`).then(r => r.data)

// ── HW Health ─────────────────────────────────────────────────────────────────
export interface SmartDisk {
  device: string; model: string; size: string
  temperature: number; smart_status: string; reallocated_sectors: number
}
export interface NodeHwHealth {
  node: string; cpu_temp: number; motherboard_temp: number; nvme_temp: number
  fan_speed: number; disks: SmartDisk[]
}
export const getHwHealth = (clusterId?: string) =>
  api.get<NodeHwHealth[]>('/hw-health', { params: { cluster_id: clusterId } }).then(r => r.data)

// ── Restore Wizard ────────────────────────────────────────────────────────────
export interface BackupEntry {
  volid: string; vmid: number; vm_name: string; node: string
  ctime: number; size: number; size_human: string; format: string
}
export const listBackupsForRestore = (clusterId?: string) =>
  api.get<BackupEntry[]>('/restore/backups', { params: { cluster_id: clusterId } }).then(r => r.data)
export const executeRestore = (clusterId: string | undefined, data: {
  volid: string; vmid: number; node: string; storage: string; start: boolean
}) => api.post('/restore/execute', { cluster_id: clusterId, ...data }).then(r => r.data)

// ── Log Aggregation ───────────────────────────────────────────────────────────
export interface LogEntry {
  timestamp: string; level: string; message: string
  source: string; vm_name: string; vmid: number; cluster_id: string
}
export const getAggregatedLogs = (clusterId?: string, lines = 500) =>
  api.get<LogEntry[]>('/logs/aggregate', { params: { cluster_id: clusterId, lines } }).then(r => r.data)
