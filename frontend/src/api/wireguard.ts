import api from './client'

export interface WgServer {
  id: string
  cluster_id: string
  node: string
  public_key: string
  port: number
  subnet: string
  dns?: string
  status: string
}

export interface WgPeer {
  id: string
  server_id: string
  name: string
  public_key: string
  allowed_ips: string
  created_at: string
}

export interface WgPeerConfig {
  config: string
  qr_code?: string
}

export async function getWgStatus(clusterId: string, node: string): Promise<{ installed: boolean; server?: WgServer; active_peers: number | null }> {
  try {
    const r = await api.get(`/clusters/${clusterId}/nodes/${node}/wireguard/status`)
    return r.data
  } catch {
    return { installed: false, active_peers: 0 }
  }
}

export async function setupWireguard(
  clusterId: string, node: string,
  params: object
): Promise<WgServer> {
  const r = await api.post(`/clusters/${clusterId}/nodes/${node}/wireguard/setup`, params)
  return r.data
}

export async function listPeers(clusterId: string, node: string): Promise<WgPeer[]> {
  try {
    const r = await api.get(`/clusters/${clusterId}/nodes/${node}/wireguard/peers`)
    return r.data
  } catch {
    return []
  }
}

export async function addPeer(
  clusterId: string, node: string,
  params: { name: string; allowed_ips: string; public_key?: string }
): Promise<WgPeerConfig> {
  const r = await api.post(`/clusters/${clusterId}/nodes/${node}/wireguard/peers`, params)
  return r.data
}

export async function deletePeer(clusterId: string, node: string, peerId: string): Promise<void> {
  await api.delete(`/clusters/${clusterId}/nodes/${node}/wireguard/peers/${peerId}`)
}

export async function toggleWg(clusterId: string, node: string, action: 'start' | 'stop'): Promise<void> {
  await api.post(`/clusters/${clusterId}/nodes/${node}/wireguard/toggle`, { action })
}
