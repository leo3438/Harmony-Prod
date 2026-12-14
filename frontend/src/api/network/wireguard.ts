import api from '../client'

// These wait for SSH, and the setup installs packages
const SLOW = { timeout: 120_000 }

export interface WgServer {
  id: string
  cluster_id: string
  node: string
  public_key: string
  ssh_host: string
  ssh_user: string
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
  const r = await api.get(`/clusters/${clusterId}/nodes/${node}/wireguard/status`, SLOW)
  return r.data
}

export async function setupWireguard(
  clusterId: string, node: string,
  params: object
): Promise<WgServer> {
  const r = await api.post(`/clusters/${clusterId}/nodes/${node}/wireguard/setup`, params, SLOW)
  return r.data
}

export async function listPeers(clusterId: string, node: string): Promise<WgPeer[]> {
  const r = await api.get(`/clusters/${clusterId}/nodes/${node}/wireguard/peers`)
  return r.data
}

export async function addPeer(
  clusterId: string, node: string,
  params: { name: string; allowed_ips: string; public_key?: string }
): Promise<WgPeerConfig> {
  const r = await api.post(`/clusters/${clusterId}/nodes/${node}/wireguard/peers`, params, SLOW)
  return r.data
}

export async function deletePeer(clusterId: string, node: string, peerId: string): Promise<void> {
  await api.delete(`/clusters/${clusterId}/nodes/${node}/wireguard/peers/${peerId}`, SLOW)
}

export async function toggleWg(clusterId: string, node: string, action: 'start' | 'stop'): Promise<void> {
  await api.post(`/clusters/${clusterId}/nodes/${node}/wireguard/toggle`, { action }, SLOW)
}
