import api from '../client'

export interface CephStatus {
  health: {
    status: string
  }
  pgmap: {
    pgs_by_state?: Array<{ state_name: string; count: number }>
    num_pgs: number
    bytes_used: number
    bytes_avail: number
    bytes_total: number
  }
  osdmap: {
    num_osds: number
    num_up_osds: number
    num_in_osds: number
  }
}

export interface CephPool {
  pool: string
  size: number
  pg_num: number
  used: number
  used_pct: number
}

export interface CephOsd {
  id: number
  name: string
  status: string
  host: string
  weight: number
  used_pct: number
}

export const getCephStatus = (clusterId: string, node: string): Promise<CephStatus> =>
  api.get<CephStatus>(`/clusters/${clusterId}/ceph/status`, { params: { node } })
     .then(r => r.data)

export const listCephPools = (clusterId: string, node: string): Promise<CephPool[]> =>
  api.get<CephPool[]>(`/clusters/${clusterId}/ceph/pools`, { params: { node } })
     .then(r => r.data)

export const listCephOsds = (clusterId: string, node: string): Promise<CephOsd[]> =>
  api.get<CephOsd[]>(`/clusters/${clusterId}/ceph/osds`, { params: { node } })
     .then(r => r.data)
