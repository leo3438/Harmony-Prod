import type { VmStatusResult } from '../api/machines/actions'
import type { Vm, VmStatus } from '../api/types'

type VmIds = Pick<Vm, 'vmid' | 'cluster_id' | 'type'> & { node?: string }

/** Updates a VM with its live status, keeping known values the server left out. */
export function mergeVmStatus(prev: Vm | null, ids: VmIds, status: VmStatusResult): Vm {
  return {
    ...prev,
    ...ids,
    node: ids.node || prev?.node || 'unknown',
    name: status.name ?? prev?.name ?? `VM ${ids.vmid}`,
    status: status.status as VmStatus,
    cpu: status.cpu ?? prev?.cpu ?? 0,
    // Proxmox calls it "cpus", the other hypervisors "maxcpu"
    maxcpu: status.maxcpu ?? status.cpus ?? prev?.maxcpu ?? 0,
    mem: status.mem ?? prev?.mem ?? 0,
    maxmem: status.maxmem ?? prev?.maxmem ?? 0,
    disk: status.disk ?? prev?.disk ?? 0,
    maxdisk: status.maxdisk ?? prev?.maxdisk ?? 0,
    uptime: status.uptime ?? prev?.uptime ?? 0,
  }
}
