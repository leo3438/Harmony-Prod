import api from '../client'

export interface Client {
  id: string
  name: string
  company: string
  email: string
  phone: string
  address: string
  notes: string
  color: string
  vm_count?: number
  resources?: ClientResource[]
  created_at: string
  updated_at: string
}

export interface ClientResource {
  id: string
  client_id: string
  cluster_id: string
  node: string
  vmid: number
  vmtype: string
  vm_name: string
  created_at: string
}

export const getClients = () =>
  api.get<Client[]>('/clients').then(r => r.data)

export const getClient = (id: string) =>
  api.get<Client>(`/clients/${id}`).then(r => r.data)

export const createClient = (data: Partial<Client>) =>
  api.post<Client>('/clients', data).then(r => r.data)

export const updateClient = (id: string, data: Partial<Client>) =>
  api.put<Client>(`/clients/${id}`, data).then(r => r.data)

export const deleteClient = (id: string) =>
  api.delete(`/clients/${id}`).then(r => r.data)

export const assignResource = (clientId: string, resource: Omit<ClientResource, 'id' | 'client_id' | 'created_at'>) =>
  api.post<ClientResource>(`/clients/${clientId}/resources`, resource).then(r => r.data)

export const unassignResource = (clientId: string, resourceId: string) =>
  api.delete(`/clients/${clientId}/resources/${resourceId}`).then(r => r.data)
