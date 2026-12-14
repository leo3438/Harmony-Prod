import api from '../client'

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

export async function getZammadConfig(): Promise<ZammadConfig> {
  const r = await api.get('/zammad/config')
  return r.data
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
  const r = await api.get('/zammad/tickets')
  return r.data
}

export async function getVmTickets(vmid: number): Promise<ZammadTicket[]> {
  const r = await api.get(`/zammad/tickets/vm/${vmid}`)
  return r.data
}

export async function createTicket(data: { title: string; body: string; vm_id?: number }): Promise<ZammadTicket> {
  const r = await api.post('/zammad/tickets', data)
  return r.data
}
