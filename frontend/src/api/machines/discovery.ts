import api from '../client'

export interface PortEntry {
  proto: string
  port: number
  local_address: string
  pid?: string
  process?: string
}

export interface ServiceEntry {
  name: string
  active: string
  description: string
}

export interface DiscoveryResult {
  id: string
  cluster_id: string
  vmid: number
  ssh_host: string
  discovered_at: string
  os_info: string
  services: ServiceEntry[]
  ports: PortEntry[]
  disk_info: string
  memory_info: string
}

export const runDiscovery = async (
  clusterId: string,
  vmType: string,
  vmid: number,
  params: object
): Promise<{ discovery_id: string }> => {
  const res = await api.post<{ discovery_id: string }>(
    `/clusters/${clusterId}/vms/${vmType}/${vmid}/discover`,
    params
  )
  return res.data
}

export const getDiscovery = async (
  clusterId: string,
  vmType: string,
  vmid: number
): Promise<DiscoveryResult | null> => {
  const res = await api.get<DiscoveryResult | null>(
    `/clusters/${clusterId}/vms/${vmType}/${vmid}/discovery`
  )
  return res.data
}

export const getInventory = async (): Promise<DiscoveryResult[]> => {
  const res = await api.get<DiscoveryResult[]>('/discovery/inventory')
  return res.data ?? []
}
