import api from './client'
export async function listPciDevices(clusterId: string, node: string): Promise<{devices: any[]}> {
  const r = await api.get(`/api/clusters/${clusterId}/nodes/${node}/pci`)
  return r.data
}
export async function listVmPci(clusterId: string, vmid: number, node: string): Promise<{pci_devices: any[]}> {
  const r = await api.get(`/api/clusters/${clusterId}/vms/qemu/${vmid}/pci`, { params: { node } })
  return r.data
}
export async function addPciToVm(clusterId: string, vmid: number, payload: { node: string; slot: string; pci_id: string; pcie?: boolean; rombar?: boolean }): Promise<any> {
  const r = await api.post(`/api/clusters/${clusterId}/vms/qemu/${vmid}/pci`, payload)
  return r.data
}
export async function removePciFromVm(clusterId: string, vmid: number, slot: string, node: string): Promise<any> {
  const r = await api.delete(`/api/clusters/${clusterId}/vms/qemu/${vmid}/pci/${slot}`, { params: { node } })
  return r.data
}
