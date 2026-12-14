import api from '../client'

export interface CloneParams {
  node:         string
  newid:        number
  name?:        string
  target?:      string
  storage?:     string
  full?:        boolean
  snapname?:    string
  description?: string
}

export const getNextVmid = (clusterId: string): Promise<number> =>
  api.get<{ vmid: number }>(`/clusters/${clusterId}/nextid`).then(r => r.data.vmid)

export const cloneVm = (
  clusterId: string,
  vmType: 'qemu' | 'lxc',
  vmid: number,
  params: CloneParams
): Promise<{ upid: string; newid: number }> =>
  api.post(`/clusters/${clusterId}/vms/${vmType}/${vmid}/clone`, params)
     .then(r => r.data)
