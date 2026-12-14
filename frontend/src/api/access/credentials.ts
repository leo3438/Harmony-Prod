import api from '../client'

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

export async function listCredentials(): Promise<Credential[]> {
  const r = await api.get('/credentials')
  return r.data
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
