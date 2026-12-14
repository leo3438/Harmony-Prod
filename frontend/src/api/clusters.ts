import api from './client'
import type { Cluster, PveNode, Vm, TopologyData, NodeMetrics, HypervisorType } from './types'

export const getClusters = () =>
  api.get<Cluster[]>('/clusters', { timeout: 30_000 }).then(r => r.data)

export interface AddClusterPayload {
  name: string
  type?: HypervisorType
  host: string
  port?: number
  username?: string
  password?: string
  token_id?: string
  token_secret?: string
  verify_ssl?: boolean
  ssh_key?: string
  tls?: boolean
  client_cert?: string
  client_key?: string
  region?: string
}

export const addCluster = (payload: AddClusterPayload) =>
  api.post<Cluster>('/clusters', payload, { timeout: 60_000 }).then(r => r.data)

export interface ClusterSettings {
  name: string
  type: HypervisorType
  host: string
  port: number
  verify_ssl: boolean
  username: string | null
  token_id: string | null
  region: string | null
  client_cert: string | null
  tls: boolean | null
  /** Names of the secrets the server keeps and never shows */
  saved_secrets: string[]
}

export const getClusterSettings = (id: string) =>
  api.get<ClusterSettings>(`/clusters/${id}/settings`).then(r => r.data)

/** A secret left out keeps its current value */
export const updateCluster = (id: string, payload: AddClusterPayload): Promise<void> =>
  api.put(`/clusters/${id}`, payload, { timeout: 60_000 }).then(() => undefined)

export const deleteCluster = (id: string): Promise<void> =>
  api.delete(`/clusters/${id}`).then(() => undefined)

/** Tests the connection now; the cluster is reconnected when it answers */
export const pingCluster = (clusterId: string) =>
  api.post<{ ok: boolean; msg: string }>(`/clusters/${clusterId}/ping`).then(r => r.data)

export const getClusterNodes = (clusterId: string) =>
  api.get<{ data: PveNode[] }>(`/clusters/${clusterId}/nodes`).then(r => r.data.data ?? [])

export const getClusterVms = (clusterId: string) =>
  api.get<{ vms: Vm[] }>(`/clusters/${clusterId}/vms`).then(r => r.data.vms ?? [])

export const getTopology = (clusterId: string) =>
  api.get<TopologyData>(`/clusters/${clusterId}/topology`).then(r => r.data)

export const getNodeMetrics = (clusterId: string, points = 60) =>
  api.get<Record<string, NodeMetrics>>(`/metrics/cluster/${clusterId}/nodes`, {
    params: { points },
  }).then(r => r.data)
