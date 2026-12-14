import api from '../client'

export interface CalendarEntry {
  date: string  // YYYY-MM-DD
  cluster_id: string
  vm_name: string
  policy_name?: string
  status?: 'success' | 'error' | 'planned'
  size_bytes?: number
  type: 'planned' | 'executed'
}

export interface BackupCalendarData {
  scheduled: CalendarEntry[]
  executed: CalendarEntry[]
  errors?: string[]
}

export const getBackupCalendar = (
  clusterId?: string,
  month?: string
): Promise<BackupCalendarData> => {
  const params: Record<string, string> = {}
  if (clusterId) params.cluster_id = clusterId
  if (month) params.month = month
  return api.get<BackupCalendarData>('/backup-calendar', { params }).then(r => r.data)
}
