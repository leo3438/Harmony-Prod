import api from './client'

export interface TimelineEvent {
  id: string
  type: string
  title: string
  description: string
  cluster_id?: string
  node?: string
  vmid?: number
  severity?: 'info' | 'warning' | 'error' | 'success'
  ts: string  // ISO datetime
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
  return api.get<TimelineEvent[]>('/api/timeline/', { params: p }).then(r => r.data)
}
