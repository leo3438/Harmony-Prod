import api from './client'

export const getVmTags = (
  clusterId: string,
  vmType: 'qemu' | 'lxc',
  vmid: number,
  node: string
): Promise<string[]> =>
  api.get<{ tags: string[] }>(
    `/clusters/${clusterId}/vms/${vmType}/${vmid}/tags`,
    { params: { node } }
  ).then(r => r.data.tags ?? (Array.isArray(r.data) ? r.data : []))

export const setVmTags = (
  clusterId: string,
  vmType: 'qemu' | 'lxc',
  vmid: number,
  node: string,
  tags: string[]
): Promise<void> =>
  api.put(
    `/clusters/${clusterId}/vms/${vmType}/${vmid}/tags`,
    { node, tags }
  ).then(() => undefined)

export const listClusterTags = (clusterId: string): Promise<string[]> =>
  api.get<{ tags: string[] }>(`/clusters/${clusterId}/tags`).then(r => r.data.tags ?? (Array.isArray(r.data) ? r.data : []))
