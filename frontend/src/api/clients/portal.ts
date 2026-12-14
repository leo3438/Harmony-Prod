import api from '../client'
import type { Client } from './clients'

export interface PortalMe {
  user: { username: string; role: 'client' }
  client: Client & { resources: import('./clients').ClientResource[]; vm_count: number }
}

export interface PortalVm {
  vmid: number
  name: string
  type: string
  node: string
  cluster_id: string
  status: string
  cpu: number
  maxcpu: number
  mem: number
  maxmem: number
  disk: number
  maxdisk: number
  uptime: number
}

export const getPortalMe = () =>
  api.get<PortalMe>('/portal/me').then(r => r.data)

export const getPortalVms = () =>
  api.get<{ vms: PortalVm[] }>('/portal/vms').then(r => r.data.vms)

export const getClientCredentials = (clientId: string) =>
  api.get<{ has_credentials: boolean; username: string | null }>(`/clients/${clientId}/credentials`).then(r => r.data)

export const setClientCredentials = (clientId: string, username: string, password: string) =>
  api.post(`/clients/${clientId}/credentials`, { username, password }).then(r => r.data)

export const deleteClientCredentials = (clientId: string) =>
  api.delete(`/clients/${clientId}/credentials`).then(r => r.data)
