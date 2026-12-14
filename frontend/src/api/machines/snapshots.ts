import api from '../client'

export interface Snapshot {
  name: string
  description?: string
  snaptime?: number   // Unix timestamp
  vmstate?: number    // 1 = RAM inclus (QEMU seulement)
  parent?: string     // snapshot parent (arbre)
}

export interface CreateSnapshotParams {
  node: string
  snapname: string
  description?: string
  vmstate?: boolean   // QEMU uniquement
}

export const listSnapshots = (
  clusterId: string,
  vmType: 'qemu' | 'lxc',
  vmid: number,
  node: string
): Promise<Snapshot[]> =>
  api.get<{ snapshots: Snapshot[] }>(
    `/clusters/${clusterId}/vms/${vmType}/${vmid}/snapshots`,
    { params: { node } }
  ).then(r => r.data.snapshots ?? (Array.isArray(r.data) ? r.data : []))

export const createSnapshot = (
  clusterId: string,
  vmType: 'qemu' | 'lxc',
  vmid: number,
  params: CreateSnapshotParams
): Promise<{ upid: string }> =>
  api.post(`/clusters/${clusterId}/vms/${vmType}/${vmid}/snapshots`, params)
     .then(r => r.data)

export const rollbackSnapshot = (
  clusterId: string,
  vmType: 'qemu' | 'lxc',
  vmid: number,
  snapname: string,
  node: string
): Promise<{ upid: string }> =>
  api.post(`/clusters/${clusterId}/vms/${vmType}/${vmid}/snapshots/${snapname}/rollback`, { node })
     .then(r => r.data)

export const deleteSnapshot = (
  clusterId: string,
  vmType: 'qemu' | 'lxc',
  vmid: number,
  snapname: string,
  node: string
): Promise<{ upid: string }> =>
  api.delete(`/clusters/${clusterId}/vms/${vmType}/${vmid}/snapshots/${snapname}`, { params: { node } })
     .then(r => r.data)
