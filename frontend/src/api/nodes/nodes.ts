import api from '../client'

export interface NodeStatus {
  cpu: number                     // 0-1
  memory: { used: number; total: number; free: number }
  swap:   { used: number; total: number; free: number }
  loadavg: [number, number, number]
  uptime: number                  // secondes
  pveversion?: string
  kversion?: string
  cpuinfo?: {
    cpus: number
    model: string
    mhz: string
    sockets: number
    cores: number
    threads: number
    hvm?: string
  }
  rootfs?: { avail: number; free: number; total: number; used: number }
}

export interface NetworkIface {
  iface: string
  type: string          // 'eth', 'bridge', 'bond', 'OVSBridge', 'veth', ...
  address?: string
  cidr?: string
  active?: number
  autostart?: number
  comments?: string
  bridge_ports?: string
}

export interface StoragePool {
  storage: string
  type: string
  content?: string
  avail?: number
  total?: number
  used?: number
  active?: number
  enabled?: number
  shared?: number
}

export interface NodeDetail {
  status:  NodeStatus
  network: NetworkIface[]
  storage: StoragePool[]
}

export const fetchNodeDetail = (
  clusterId: string,
  node: string
): Promise<NodeDetail> =>
  api.get<NodeDetail>(`/clusters/${clusterId}/nodes/${node}`)
     .then(r => r.data)

export const fetchNodes = (
  clusterId: string
): Promise<Array<{ node: string; status: string; cpu: number; maxcpu: number; mem: number; maxmem: number; uptime: number }>> =>
  api.get<{ data: any[] }>(`/clusters/${clusterId}/nodes`)
     .then(r => r.data.data ?? [])
