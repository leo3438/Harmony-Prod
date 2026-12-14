import api from '../client'

export interface PfSenseStatus {
  hostname: string
  version: string
  uptime: string
  cpu_load: string
}

export interface PfSenseInterface {
  name: string
  descr: string
  ipaddr: string
  subnet: string
  status: string
  type: 'wan' | 'lan' | 'opt'
}

export interface PfSenseRule {
  tracker: string
  interface: string
  action: 'pass' | 'block' | 'reject'
  protocol: string
  src: string
  dst: string
  dst_port: string
  descr: string
  enabled: boolean
}

export interface PfSenseLease {
  ip: string
  mac: string
  hostname: string
  starts: string
  ends: string
}

const base = (clusterId: string, vmid: number) =>
  `/clusters/${clusterId}/vms/qemu/${vmid}/pfsense`

export const detectPfSense = async (
  clusterId: string,
  vmid: number
): Promise<{ is_pfsense: boolean; detected_by: string }> => {
  const res = await api.get(`${base(clusterId, vmid)}/detect`)
  return res.data
}

export const connectPfSense = async (
  clusterId: string,
  vmid: number,
  creds: object
): Promise<{ success: boolean; message: string; system_info?: PfSenseStatus }> => {
  const res = await api.post(`${base(clusterId, vmid)}/connect`, creds)
  return res.data
}

export const getPfSenseStatus = async (
  clusterId: string,
  vmid: number
): Promise<PfSenseStatus> => {
  const res = await api.get<PfSenseStatus>(`${base(clusterId, vmid)}/status`)
  return res.data
}

export const getPfSenseInterfaces = async (
  clusterId: string,
  vmid: number
): Promise<PfSenseInterface[]> => {
  const res = await api.get<{ interfaces: PfSenseInterface[] }>(`${base(clusterId, vmid)}/interfaces`)
  return res.data.interfaces ?? []
}

export const getPfSenseRules = async (
  clusterId: string,
  vmid: number
): Promise<PfSenseRule[]> => {
  const res = await api.get<{ rules: PfSenseRule[] }>(`${base(clusterId, vmid)}/rules`)
  return res.data.rules ?? []
}

export const createPfSenseRule = async (
  clusterId: string,
  vmid: number,
  rule: object
): Promise<void> => {
  await api.post(`${base(clusterId, vmid)}/rules`, rule)
}

export const deletePfSenseRule = async (
  clusterId: string,
  vmid: number,
  tracker: string
): Promise<void> => {
  await api.delete(`${base(clusterId, vmid)}/rules/${tracker}`)
}

export const getPfSenseDhcp = async (
  clusterId: string,
  vmid: number
): Promise<PfSenseLease[]> => {
  const res = await api.get<{ leases: PfSenseLease[] }>(`${base(clusterId, vmid)}/dhcp`)
  return res.data.leases ?? []
}

export const getPfSenseRoutes = async (
  clusterId: string,
  vmid: number
): Promise<object[]> => {
  const res = await api.get<{ routes: object[] }>(`${base(clusterId, vmid)}/routes`)
  return res.data.routes ?? []
}
