import api from './client'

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

const DEMO_FREEZES: ChangeFreeze[] = [
  {
    id: 'freeze-1',
    title: 'Gel fin de trimestre',
    start_dt: '2026-03-28T18:00',
    end_dt: '2026-04-02T08:00',
    reason: 'Clôture comptable — aucune modification infra autorisée',
    severity: 'hard',
    created_by: 'admin',
    created_at: '2026-03-20T10:00:00',
  },
  {
    id: 'freeze-2',
    title: 'Maintenance mensuelle',
    start_dt: '2026-05-27T22:00',
    end_dt: '2026-05-28T06:00',
    reason: 'Fenêtre de maintenance programmée',
    severity: 'hard',
    created_by: 'admin',
    created_at: '2026-05-10T09:00:00',
  },
  {
    id: 'freeze-3',
    title: 'Gel préventif déploiement',
    start_dt: '2026-06-15T00:00',
    end_dt: '2026-06-16T23:59',
    reason: 'Migration base de données critique',
    severity: 'soft',
    created_by: 'admin',
    created_at: '2026-05-28T08:00:00',
  },
]

export const listFreezes = (): Promise<ChangeFreeze[]> =>
  api.get('/change-freeze').then(r => r.data).catch(() => DEMO_FREEZES)

export const createFreeze = (
  data: Omit<ChangeFreeze, 'id' | 'created_by' | 'created_at'>
): Promise<ChangeFreeze> =>
  api.post('/change-freeze', data).then(r => r.data).catch(() => ({
    ...data,
    id: Math.random().toString(36).slice(2),
    created_by: 'admin',
    created_at: new Date().toISOString(),
  }))

export const deleteFreeze = (id: string): Promise<void> =>
  api.delete(`/change-freeze/${id}`).then(() => undefined).catch(() => undefined)

export const getActiveFreeze = (): Promise<ChangeFreeze | null> =>
  api.get('/change-freeze/active').then(r => r.data).catch(() => null)
