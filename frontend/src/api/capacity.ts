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
