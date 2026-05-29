import api from './client'

export type FwAction  = 'ACCEPT' | 'DROP' | 'REJECT'
export type FwType    = 'in' | 'out' | 'forward'
export type FwProto   = 'tcp' | 'udp' | 'icmp' | 'any'

export interface FirewallRule {
  pos:      number
  type:     FwType
  action:   FwAction
  enable:   number
  comment?: string
  source?:  string
  dest?:    string
  dport?:   string
  sport?:   string
  proto?:   string
  macro?:   string
  iface?:   string
  log?:     string
}

export interface FirewallOptions {
  enable:         number
  policy_in?:     string
  policy_out?:    string
  dhcp?:          number
  ipfilter?:      number
  log_level_in?:  string
  log_level_out?: string
  macfilter?:     number
  ndp?:           number
  radv?:          number
}

export const listVmRules = (
  clusterId: string, vmType: string, vmid: number, node: string
): Promise<FirewallRule[]> =>
  api.get<{ rules: FirewallRule[] }>(
    `/clusters/${clusterId}/vms/${vmType}/${vmid}/firewall/rules`,
    { params: { node } }
  ).then(r => r.data.rules ?? [])

export const createVmRule = (
  clusterId: string, vmType: string, vmid: number,
  rule: Partial<FirewallRule> & { node: string }
): Promise<void> =>
  api.post(`/clusters/${clusterId}/vms/${vmType}/${vmid}/firewall/rules`, rule)
     .then(() => undefined)

export const updateVmRule = (
  clusterId: string, vmType: string, vmid: number, pos: number,
  rule: Partial<FirewallRule> & { node: string }
): Promise<void> =>
  api.put(`/clusters/${clusterId}/vms/${vmType}/${vmid}/firewall/rules/${pos}`, rule)
     .then(() => undefined)

export const deleteVmRule = (
  clusterId: string, vmType: string, vmid: number, pos: number, node: string
): Promise<void> =>
  api.delete(`/clusters/${clusterId}/vms/${vmType}/${vmid}/firewall/rules/${pos}`,
             { params: { node } })
     .then(() => undefined)

export const getVmFwOptions = (
  clusterId: string, vmType: string, vmid: number, node: string
): Promise<FirewallOptions> =>
  api.get<{ options: FirewallOptions }>(
    `/clusters/${clusterId}/vms/${vmType}/${vmid}/firewall/options`,
    { params: { node } }
  ).then(r => r.data.options ?? { enable: 0 })

export const updateVmFwOptions = (
  clusterId: string, vmType: string, vmid: number,
  opts: Partial<FirewallOptions> & { node: string }
): Promise<void> =>
  api.put(`/clusters/${clusterId}/vms/${vmType}/${vmid}/firewall/options`, opts)
     .then(() => undefined)

export const listClusterRules = (clusterId: string): Promise<FirewallRule[]> =>
  api.get<{ rules: FirewallRule[] }>(`/clusters/${clusterId}/firewall/rules`)
     .then(r => r.data.rules ?? [])
