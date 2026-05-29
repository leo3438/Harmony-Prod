import api from './client'

export interface ConsoleTicket {
  ticket:      string
  port:        number
  cert:        string
  console_url: string
  host:        string
  pve_port:    number
  node:        string
  vmid:        number
  vm_type:     string
}

export const createConsole = (
  clusterId: string,
  vmType: 'qemu' | 'lxc',
  vmid: number,
  node: string
): Promise<ConsoleTicket> =>
  api.post<ConsoleTicket>(
    `/clusters/${clusterId}/vms/${vmType}/${vmid}/console`,
    { node }
  ).then(r => r.data)

export const createTermProxy = (
  clusterId: string,
  vmType: 'qemu' | 'lxc',
  vmid: number,
  node: string
): Promise<ConsoleTicket> =>
  api.post<ConsoleTicket>(
    `/clusters/${clusterId}/vms/${vmType}/${vmid}/termproxy`,
    { node }
  ).then(r => r.data)
