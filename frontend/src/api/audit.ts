import api from './client'

export interface AuditEntry {
  id: number
  ts: string
  method: string
  path: string
  status: number
  duration_ms: number
  ip: string
  user_agent: string
  body_summary: string
}

export const listAuditLog = (limit = 200): Promise<AuditEntry[]> =>
  api.get<{ entries: AuditEntry[] }>('/api/audit', { params: { limit } })
     .then(r => r.data.entries)

export const clearAuditLog = (): Promise<void> =>
  api.delete('/api/audit').then(() => undefined)
