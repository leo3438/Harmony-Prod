import api from '../client'

export interface NodeNetworkIface {
  iface: string
  type: string
  active: boolean
  autostart: boolean
  address?: string
  netmask?: string
  bridge_ports?: string
  comments?: string
}

export interface VmNetIface {
  key: string
  bridge: string
  model: string
  mac: string
  raw: string
}

export const listNodeNetworks = (clusterId: string, node: string): Promise<NodeNetworkIface[]> =>
  api.get<NodeNetworkIface[]>(`/clusters/${clusterId}/nodes/${node}/networks`).then(r => r.data)

export const listVmNetworks = (
  clusterId: string,
  vmType: 'qemu' | 'lxc',
  vmid: number,
  node: string,
): Promise<VmNetIface[]> =>
  api
    .get<VmNetIface[]>(`/clusters/${clusterId}/vms/${vmType}/${vmid}/networks`, { params: { node } })
    .then(r => r.data)
