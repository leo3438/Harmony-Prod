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
  verify_ssl?: boolean
  ssh_key?: string
  tls?: boolean
  region?: string
}

export const addCluster = (payload: AddClusterPayload) =>
  api.post<Cluster>('/clusters', payload).then(r => r.data)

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
