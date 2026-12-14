import api from '../client'

export interface AuditEntry {
  id: number
  ts: string
  method: string
  path: string
  status: number
  duration_ms: number
  ip: string
  username: string
  user_agent: string
  body_summary: string
}

export const listAuditLog = (limit = 200): Promise<AuditEntry[]> =>
  api.get('/audit', { params: { limit } }).then(r => {
    const d = r.data
    if (Array.isArray(d)) return d as AuditEntry[]
    if (d && Array.isArray(d.entries)) return d.entries as AuditEntry[]
    return []
  })

export const clearAuditLog = (): Promise<void> =>
  api.delete('/audit').then(() => undefined)
