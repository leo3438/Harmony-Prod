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
  snap_name?: string
  hour: number
  minute: number
  days: DayOfWeek[]
  enabled: boolean
  last_run?: string | null
}

export type ScheduleCreate = Omit<Schedule, 'id' | 'last_run'>

export const listSchedules = (): Promise<Schedule[]> =>
  api.get<{ schedules: Schedule[] }>('/api/schedules').then(r => r.data.schedules)

export const createSchedule = (data: ScheduleCreate): Promise<Schedule> =>
  api.post<{ schedule: Schedule }>('/api/schedules', data).then(r => r.data.schedule)

export const updateSchedule = (id: string, data: Partial<ScheduleCreate>): Promise<Schedule> =>
  api.put<{ schedule: Schedule }>(`/api/schedules/${id}`, data).then(r => r.data.schedule)

export const deleteSchedule = (id: string): Promise<void> =>
  api.delete(`/api/schedules/${id}`).then(() => undefined)

export const toggleSchedule = (id: string): Promise<Schedule> =>
  api.post<{ schedule: Schedule }>(`/api/schedules/${id}/toggle`).then(r => r.data.schedule)

export const runScheduleNow = (id: string): Promise<{ ok: boolean }> =>
  api.post<{ ok: boolean }>(`/api/schedules/${id}/run`).then(r => r.data)
