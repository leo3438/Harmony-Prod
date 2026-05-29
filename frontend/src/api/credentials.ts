import api from './client'

export interface Credential {
  id: string
  name: string
  type: 'ssh_password' | 'ssh_key' | 'api_token' | 'pfsense' | 'custom'
  host: string
  port: number
  username: string
  secret: string
  description: string
  tags: string
  created_at: string
  last_used?: string
}

const DEMO: Credential[] = [
  { id: 'demo-1', name: 'pve01 root', type: 'ssh_password', host: '192.168.1.10', port: 22, username: 'root', secret: '***', description: 'Nœud Proxmox principal', tags: 'proxmox,prod', created_at: '2026-05-01T00:00:00' },
  { id: 'demo-2', name: 'Proxmox API Token', type: 'api_token', host: '192.168.1.10', port: 8006, username: 'root@pam', secret: '***', description: 'Token API PVE', tags: 'api,proxmox', created_at: '2026-05-02T00:00:00' },
  { id: 'demo-3', name: 'pfSense firewall', type: 'pfsense', host: '192.168.1.1', port: 443, username: 'admin', secret: '***', description: 'Firewall principal', tags: 'firewall', created_at: '2026-05-03T00:00:00' },
]

export async function listCredentials(): Promise<Credential[]> {
  try {
    const r = await api.get('/credentials')
    return r.data
  } catch {
    return DEMO
  }
}

export async function createCredential(data: Omit<Credential, 'id' | 'created_at'>): Promise<Credential> {
  const r = await api.post('/credentials', data)
  return r.data
}

export async function updateCredential(id: string, data: Partial<Credential>): Promise<Credential> {
  const r = await api.put(`/credentials/${id}`, data)
  return r.data
}

export async function deleteCredential(id: string): Promise<void> {
  await api.delete(`/credentials/${id}`)
}

export async function testCredential(id: string): Promise<{ success: boolean; message: string; latency_ms?: number }> {
  try {
    const r = await api.post(`/credentials/${id}/test`)
    return r.data
  } catch (e: unknown) {
    const err = e as { response?: { data?: { message?: string } } }
    return { success: false, message: err?.response?.data?.message ?? 'Erreur de connexion' }
  }
}
