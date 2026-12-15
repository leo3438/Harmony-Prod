import api from '../client'

export type TimelineType = 'vm_action' | 'snapshot' | 'backup' | 'migration' | 'maintenance'

/** Une action du journal d'audit, racontée en français par le backend. */
export interface TimelineEvent {
  id: string
  type: TimelineType
  title: string
  description: string      // « par admin », et « échec (code 502) » si besoin
  cluster_id: string | null
  cluster_name: string | null
  node: string | null
  vmid: string | null
  severity: 'success' | 'error'
  ts: string               // date ISO
}

export const getTimeline = (params?: {
  limit?: number
  cluster_id?: string
  since?: string
}): Promise<TimelineEvent[]> => {
  const p: Record<string, string> = {}
  if (params?.limit != null) p.limit = String(params.limit)
  if (params?.cluster_id) p.cluster_id = params.cluster_id
  if (params?.since) p.since = params.since
  return api.get<TimelineEvent[]>('/timeline/', { params: p }).then(r => r.data)
}
