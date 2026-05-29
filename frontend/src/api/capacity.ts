import api from './client'

export interface TrendData {
  slope: number
  forecast_7d: number
  trend: 'up' | 'down' | 'stable'
}

export interface NodeCapacity {
  node: string
  cpu: { data: number[]; trend: TrendData }
  mem: { data: number[]; trend: TrendData }
  disk: { data: number[]; trend: TrendData }
}

export const getCapacity = (
  clusterId: string,
  node: string,
  timeframe: 'week' | 'month'
): Promise<NodeCapacity> =>
  api.get<NodeCapacity>(`/clusters/${clusterId}/nodes/${node}/capacity`, {
    params: { timeframe },
  }).then(r => r.data)
