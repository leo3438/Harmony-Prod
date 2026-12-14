import api from '../client'

export interface ChangeFreeze {
  id: string
  title: string
  start_dt: string
  end_dt: string
  reason: string
  severity: 'soft' | 'hard'
  created_by: string
  created_at: string
}

export const listFreezes = (): Promise<ChangeFreeze[]> =>
  api.get('/change-freeze').then(r => r.data)

export const createFreeze = (
  data: Omit<ChangeFreeze, 'id' | 'created_by' | 'created_at'>
): Promise<ChangeFreeze> =>
  api.post('/change-freeze', data).then(r => r.data)

export const deleteFreeze = (id: string): Promise<void> =>
  api.delete(`/change-freeze/${id}`).then(() => undefined)

export const getActiveFreeze = (): Promise<ChangeFreeze | null> =>
  api.get('/change-freeze/active').then(r => r.data)
