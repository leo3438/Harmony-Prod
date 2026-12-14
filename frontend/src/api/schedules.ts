import api from './client'

export type ScheduleAction = 'start' | 'stop' | 'reboot' | 'shutdown' | 'snapshot' | 'backup'
export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6  // 0 = dimanche

export interface Schedule {
  id: string
  name: string
  cluster_id: string
  vmid: number
  node: string
  vm_type: 'qemu' | 'lxc'
  action: ScheduleAction
  /** Snapshots: what their name starts with */
  snap_name?: string
  /** Snapshots: how many of this task are kept (null: all) */
  keep_last?: number | null
  /** Backups: where they go */
  storage?: string
  hour: number
  minute: number
  days: DayOfWeek[]
  enabled: boolean
  last_run?: string | null
  last_error?: string | null
  /** Result of the last run, as Proxmox gives it */
  last_status?: 'running' | 'ok' | 'error' | 'unknown' | null
}

export type ScheduleCreate = Omit<Schedule, 'id' | 'last_run' | 'last_error' | 'last_status'>

export const listSchedules = (): Promise<Schedule[]> =>
  api.get('/schedules').then(r => {
    const d = r.data
    if (Array.isArray(d)) return d as Schedule[]
    if (d && Array.isArray(d.schedules)) return d.schedules as Schedule[]
    return []
  })

export const createSchedule = (data: ScheduleCreate): Promise<Schedule> =>
  api.post<{ schedule: Schedule }>('/schedules', data).then(r => r.data.schedule)

export const updateSchedule = (id: string, data: Partial<ScheduleCreate>): Promise<Schedule> =>
  api.put<{ schedule: Schedule }>(`/schedules/${id}`, data).then(r => r.data.schedule)

export const deleteSchedule = (id: string): Promise<void> =>
  api.delete(`/schedules/${id}`).then(() => undefined)

export const toggleSchedule = (id: string): Promise<Schedule> =>
  api.post<{ schedule: Schedule }>(`/schedules/${id}/toggle`).then(r => r.data.schedule)

export const runScheduleNow = (id: string): Promise<{ upid: string }> =>
  api.post<{ upid: string }>(`/schedules/${id}/run`).then(r => r.data)
