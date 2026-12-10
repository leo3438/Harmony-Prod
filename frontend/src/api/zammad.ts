import api from './client'

export interface ZammadConfig {
  url: string
  group_name: string
  customer_email: string
  enabled: boolean
  auto_alert: boolean
  auto_maintenance: boolean
}

export interface ZammadTicket {
  id: number
  number: string
  title: string
  state: string
  created_at: string
  updated_at: string
  url?: string
}

const DEMO_CONFIG: ZammadConfig = {
  url: '', group_name: 'Users', customer_email: 'harmony@local',
  enabled: false, auto_alert: true, auto_maintenance: true,
}

const DEMO_TICKETS: ZammadTicket[] = [
  { id: 1, number: '10001', title: '[Demo] CPU pve02 > 90%', state: 'open', created_at: '2026-05-27T10:00:00', updated_at: '2026-05-27T10:00:00', url: '#' },
  { id: 2, number: '10002', title: '[Demo] Maintenance pve01', state: 'open', created_at: '2026-05-26T08:00:00', updated_at: '2026-05-26T08:00:00', url: '#' },
  { id: 3, number: '10003', title: '[Demo] Disk usage > 85%', state: 'pending', created_at: '2026-05-25T15:30:00', updated_at: '2026-05-25T15:30:00', url: '#' },
]

export async function getZammadConfig(): Promise<ZammadConfig> {
  try {
    const r = await api.get('/zammad/config')
    return r.data
  } catch {
    return DEMO_CONFIG
  }
}

export async function saveZammadConfig(cfg: object): Promise<void> {
  await api.post('/zammad/config', cfg)
}

export async function testZammad(): Promise<{ success: boolean; message: string }> {
  try {
    const r = await api.post('/zammad/test')
    return r.data
  } catch {
    return { success: false, message: 'Erreur de connexion' }
  }
}

export async function listTickets(): Promise<ZammadTicket[]> {
  try {
    const r = await api.get('/zammad/tickets')
    return r.data
  } catch {
    return DEMO_TICKETS
  }
}

export async function getVmTickets(vmid: number): Promise<ZammadTicket[]> {
  try {
    const r = await api.get(`/zammad/tickets/vm/${vmid}`)
    return r.data
  } catch {
    return []
  }
}

export async function createTicket(data: { title: string; body: string; vm_id?: number }): Promise<ZammadTicket> {
  const r = await api.post('/zammad/tickets', data)
  return r.data
}
