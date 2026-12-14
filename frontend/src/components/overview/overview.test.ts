import { expect, it } from 'vitest'
import { describe as describeEntry, isNoise } from './audit'
import { count, since } from './words'
import type { AuditEntry } from '../../api/access/audit'

const entry = (method: string, path: string, body = '', status = 200) =>
  ({ id: 1, ts: '', method, path, status, duration_ms: 0, ip: '', username: 'a', user_agent: '', body_summary: body }) as AuditEntry
const name = (_: string, vmid: string) => `vm ${vmid}`

it('writes numbers up to ten in words', () => {
  expect(count(3, 'cluster', 'clusters')).toBe('trois clusters')
  expect(count(1, 'machine', 'machines', true)).toBe('une machine')
  expect(count(12, 'nœud', 'nœuds')).toBe('12 nœuds')
})

it('says since when', () => {
  const now = new Date('2026-12-14T12:00:00Z')
  expect(since(new Date('2026-12-14T11:48:00Z'), now)).toBe('depuis 12 min')
  expect(since(new Date('2026-12-14T09:00:00Z'), now)).toBe('depuis 3 h')
})

it('turns audit lines into plain words', () => {
  expect(describeEntry(entry('POST', '/api/clusters/c/vms/qemu/104/snapshots', '{"snapname": "avant"}'), name))
    .toMatchObject({ action: 'Création du snapshot « avant »', target: 'vm 104', result: 'Réussi' })
  expect(describeEntry(entry('DELETE', '/api/clusters/c/vms/qemu/104/snapshots/avant'), name).action).toBe('Suppression du snapshot « avant »')
  expect(describeEntry(entry('POST', '/api/clusters/c/vms/lxc/7/migrate', '{"target_node": "pve2"}'), name).action).toBe('Migration vers pve2')
  expect(describeEntry(entry('POST', '/api/clusters', '{"name": "prod"}'), name)).toMatchObject({ action: "Ajout d'un cluster", target: 'prod' })
  expect(describeEntry(entry('POST', '/api/clusters/c/vms/qemu/9/action', '{"action": "stop"}', 403), name))
    .toMatchObject({ action: 'Arrêt forcé', result: 'Refusé', tone: 'err' })
  expect(describeEntry(entry('POST', '/api/clusters/c/vms/qemu/9/action', '{"action": "start"}', 502), name).result).toBe('Échec')
})

it('leaves out logins and checks', () => {
  expect(isNoise(entry('POST', '/api/auth/login'))).toBe(true)
  expect(isNoise(entry('POST', '/api/clusters/c/vms/import-yaml/check'))).toBe(true)
  expect(isNoise(entry('POST', '/api/clusters/c/vms/qemu/1/action'))).toBe(false)
})
