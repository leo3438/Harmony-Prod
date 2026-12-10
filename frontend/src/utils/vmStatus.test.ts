import { expect, it } from 'vitest'
import { mergeVmStatus } from './vmStatus'

const ids = { vmid: 101, cluster_id: 'c1', type: 'qemu', node: 'pve9' }
const full = { status: 'running', name: 'db', cpu: 0.5, cpus: 8, mem: 1, maxmem: 2, disk: 3, maxdisk: 4, uptime: 5 }

it('reads the CPU count Proxmox returns', () => {
  expect(mergeVmStatus(null, ids, full).maxcpu).toBe(8)
  expect(mergeVmStatus(null, ids, { ...full, maxcpu: 2 }).maxcpu).toBe(2)
})

it('keeps known values the server left out', () => {
  const prev = { ...mergeVmStatus(null, ids, full), tags: 'prod' }
  const vm = mergeVmStatus(prev, { ...ids, node: '' }, { status: 'stopped' })
  expect(vm).toEqual({ ...prev, status: 'stopped' })
})

it('invents nothing for a VM it knows nothing about', () => {
  expect(mergeVmStatus(null, ids, { status: 'running' })).toEqual({
    ...ids, name: 'VM 101', status: 'running',
    cpu: 0, maxcpu: 0, mem: 0, maxmem: 0, disk: 0, maxdisk: 0, uptime: 0,
  })
})
