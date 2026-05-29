import api from './client'

export interface Pool {
  poolid: string
  comment?: string
  members?: number
}

export interface PoolDetail {
  poolid: string
  comment?: string
  vms: Array<{ vmid: number; name: string; type: string }>
}

export const listPools = (clusterId: string): Promise<Pool[]> =>
  api.get<Pool[]>(`/clusters/${clusterId}/pools`).then(r => r.data)

export const getPool = (clusterId: string, poolid: string): Promise<PoolDetail> =>
  api.get<PoolDetail>(`/clusters/${clusterId}/pools/${poolid}`).then(r => r.data)

export const createPool = (
  clusterId: string,
  poolid: string,
  comment?: string,
): Promise<void> =>
  api.post(`/clusters/${clusterId}/pools`, { poolid, comment }).then(() => undefined)

export const deletePool = (clusterId: string, poolid: string): Promise<void> =>
  api.delete(`/clusters/${clusterId}/pools/${poolid}`).then(() => undefined)

export const addVmsToPool = (
  clusterId: string,
  poolid: string,
  vmids: number[],
): Promise<void> =>
  api.post(`/clusters/${clusterId}/pools/${poolid}/members`, { vmids }).then(() => undefined)

export const removeVmsFromPool = (
  clusterId: string,
  poolid: string,
  vmids: number[],
): Promise<void> =>
  api
    .delete(`/clusters/${clusterId}/pools/${poolid}/members`, { data: { vmids } })
    .then(() => undefined)
