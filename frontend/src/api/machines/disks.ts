import api from '../client'

export interface VmDisk {
  key: string       // ex: "scsi0", "virtio0", "rootfs", "mp0"
  storage: string   // ex: "local-lvm", "local-zfs"
  size_gb: number
  format?: string   // raw, qcow2, vmdk…
  raw: string       // valeur brute depuis la config
}

export const listDisks = (
  clusterId: string,
  vmType: 'qemu' | 'lxc',
  vmid: number,
  node: string
): Promise<VmDisk[]> =>
  api.get<{ disks: VmDisk[] }>(
    `/clusters/${clusterId}/vms/${vmType}/${vmid}/disks`,
    { params: { node } }
  ).then(r => r.data.disks ?? (Array.isArray(r.data) ? r.data : []))

export const resizeDisk = (
  clusterId: string,
  vmType: 'qemu' | 'lxc',
  vmid: number,
  node: string,
  disk: string,
  sizeGb: number
): Promise<void> =>
  api.put(
    `/clusters/${clusterId}/vms/${vmType}/${vmid}/disks/${disk}/resize`,
    { node, size_gb: sizeGb }
  ).then(() => undefined)
