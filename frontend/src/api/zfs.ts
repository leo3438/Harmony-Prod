import api from './client'

export interface ZfsPool {
  name: string
  status: string
  size: number
  alloc: number
  free: number
  health: string
  vdevs?: Array<{ name: string; type: string; state: string; disks?: string[] }>
}

export const listZfsPools = (clusterId: string, node: string): Promise<ZfsPool[]> =>
  api.get<ZfsPool[]>(`/clusters/${clusterId}/nodes/${node}/zfs`)
     .then(r => r.data)

export const getZfsPool = (clusterId: string, node: string, poolName: string): Promise<ZfsPool> =>
  api.get<ZfsPool>(`/clusters/${clusterId}/nodes/${node}/zfs/${poolName}`)
     .then(r => r.data)
