import api from './client'

export interface HealthFactor {
  key: string
  label: string
  impact: number
  value?: string
}

export interface VmHealthScore {
  vmid: number
  name: string
  score: number
  factors: HealthFactor[]
}

export interface NodeHealthScore {
  node: string
  score: number
  factors: HealthFactor[]
}

export interface ClusterHealth {
  cluster_score: number
  nodes: NodeHealthScore[]
  vms: VmHealthScore[]
}

export const getClusterHealth = (clusterId: string): Promise<ClusterHealth> =>
  api.get<ClusterHealth>(`/api/clusters/${clusterId}/health`).then(r => r.data)

export const getNodeHealthScore = (clusterId: string, node: string): Promise<NodeHealthScore> =>
  api.get<NodeHealthScore>(`/api/clusters/${clusterId}/nodes/${node}/health-score`).then(r => r.data)
