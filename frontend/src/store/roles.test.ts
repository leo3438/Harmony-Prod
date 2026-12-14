import { expect, it } from 'vitest'
import { adminOnly, canOpen, redirectFor } from './roles'

const as = (role: string) => ({ id: '1', username: 'x', role }) as never

it.each([
  ['admin', '/', null],
  ['admin', '/users', null],
  ['admin', '/portal', '/'],
  ['viewer', '/', null],
  ['viewer', '/vms', null],
  ['viewer', '/account', null],
  ['viewer', '/users', 'refused'],
  ['viewer', '/accounts', 'refused'],
  ['viewer', '/terminal', 'refused'],
  ['viewer', '/portal', '/'],
  ['client', '/', '/portal'],
  ['client', '/users', '/portal'],
  ['client', '/portal', null],
  ['operator', '/users', 'refused'],
])('%s opening %s: %s', (role, path, target) => {
  expect(redirectFor(as(role), path)).toBe(target === 'refused' ? null : target)
  expect(adminOnly(as(role), path)).toBe(target === 'refused')
  expect(canOpen(as(role), path)).toBe(target === null)
})

it('restricts nothing when authentication is disabled', () => {
  expect(redirectFor(null, '/users')).toBeNull()
})
