import api from '../client'

export type Timeframe = 'hour' | 'day' | 'week' | 'month' | 'year'

export interface RrdPoint {
  time:      number
  cpu?:      number
  maxcpu?:   number
  mem?:      number
  maxmem?:   number
  disk?:     number
  maxdisk?:  number
  netin?:    number
  netout?:   number
  diskread?: number
  diskwrite?:number
  uptime?:   number
}

export const fetchNodeRrd = (
  clusterId: string, node: string, timeframe: Timeframe = 'hour'
): Promise<RrdPoint[]> =>
  api.get<{ data: RrdPoint[] }>(
    `/clusters/${clusterId}/nodes/${node}/rrd`, { params: { timeframe } }
  ).then(r => r.data.data ?? [])

export const fetchVmRrd = (
  clusterId: string, vmType: string, vmid: number,
  node: string, timeframe: Timeframe = 'hour'
): Promise<RrdPoint[]> =>
  api.get<{ data: RrdPoint[] }>(
    `/clusters/${clusterId}/vms/${vmType}/${vmid}/rrd`,
    { params: { node, timeframe } }
  ).then(r => r.data.data ?? [])
