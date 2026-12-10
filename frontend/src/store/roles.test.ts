import { expect, it } from 'vitest'
import { canOpen, redirectFor } from './roles'

const as = (role: string) => ({ id: '1', username: 'x', role }) as never

it.each([
  ['admin', '/', null],
  ['admin', '/users', null],
  ['admin', '/portal', '/'],
  ['viewer', '/', null],
  ['viewer', '/vms', null],
  ['viewer', '/totp-setup', null],
  ['viewer', '/users', '/'],
  ['viewer', '/accounts', '/'],
  ['viewer', '/terminal', '/'],
  ['viewer', '/portal', '/'],
  ['client', '/', '/portal'],
  ['client', '/users', '/portal'],
  ['client', '/portal', null],
  ['operator', '/users', '/'],
])('%s opening %s is sent to %s', (role, path, target) => {
  expect(redirectFor(as(role), path)).toBe(target)
  expect(canOpen(as(role), path)).toBe(target === null)
})

it('restricts nothing when authentication is disabled', () => {
  expect(redirectFor(null, '/users')).toBeNull()
})
