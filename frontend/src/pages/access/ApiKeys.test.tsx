import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import api from '../../api/client'
import { useAppStore } from '../../store/appStore'
import { TrustedServers } from '../../components/settings/TrustedServers'
import ApiKeys from './ApiKeys'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const KEY = { id: 'k1', name: 'nuit', role: 'viewer', created_at: '2026-12-01T00:00:00+00:00', created_by: 'arnaud', expires_at: null, last_used: null, active: true }
let root: Root
let host: HTMLElement
let replies: Record<string, unknown>
let sent: [string, unknown][]
const originalAdapter = api.defaults.adapter

beforeEach(() => {
  sent = []
  useAppStore.setState({ toasts: [] })
  vi.stubGlobal('confirm', vi.fn(() => true))
  replies = {
    '/auth/api-keys': { api_keys: [KEY, { ...KEY, id: 'k2', name: 'orpheline', created_by: null, active: false }] },
    '/trusted-servers': {
      ssh: [{ host: '[pve]:2222', type: 'ssh-ed25519', fingerprint: 'SHA256:abc' }],
      tls: [{ host: 'pve', port: 8006, fingerprint: 'ff00' }],
    },
  }
  api.defaults.adapter = async config => {
    if (config.method !== 'get') sent.push([`${config.method} ${config.url}`, config.data && JSON.parse(config.data)])
    const data = config.method === 'post' ? { key_secret: 'harmony_secret' } : replies[config.url!]
    return { status: 200, statusText: '', data, headers: {}, config }
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
  api.defaults.adapter = originalAdapter
})

const show = (page: React.ReactNode) => act(async () => root.render(<MemoryRouter>{page}</MemoryRouter>))
const click = (label: string, n = 0) => act(async () =>
  [...host.querySelectorAll('button')].filter(b => (b.textContent?.trim() || b.title) === label)[n].click())
const fill = (el: Element, value: string) => act(async () => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
})

it('creates a read-only key that expires, and shows its secret once', async () => {
  await show(<ApiKeys />)
  await click('Créer une clé')
  await fill(host.querySelector('input')!, 'ci')
  await click('Créer')
  expect(sent).toEqual([['post /auth/api-keys', { name: 'ci', role: 'viewer', days: 90 }]])
  expect(host.textContent).toContain('harmony_secret')
  await click('Fermer')
  expect(host.textContent).not.toContain('harmony_secret')
})

it('creates a key that never expires only when asked', async () => {
  await show(<ApiKeys />)
  await click('Créer une clé')
  await fill(host.querySelector('input')!, 'ci')
  await fill(host.querySelectorAll('select')[1], '')
  await click('Créer')
  expect(sent[0][1]).toMatchObject({ days: null })
})

it('tells dead keys apart, and revokes once confirmed', async () => {
  await show(<ApiKeys />)
  expect(host.textContent).toContain('inactive')
  expect(host.textContent).toContain('un compte supprimé')
  vi.mocked(confirm).mockReturnValueOnce(false)
  await click('Révoquer')
  expect(sent).toEqual([])
  await click('Révoquer')
  expect(sent[0][0]).toBe('delete /auth/api-keys/k1')
})

it('forgets the identity of the chosen server only', async () => {
  await show(<TrustedServers />)
  vi.mocked(confirm).mockReturnValueOnce(false)
  await click('Oublier')
  expect(sent).toEqual([])
  await click('Oublier', 0)
  await click('Oublier', 1)
  expect(sent).toEqual([
    ['post /trusted-servers/forget', { kind: 'tls', host: 'pve', port: 8006 }],
    ['post /trusted-servers/forget', { kind: 'ssh', host: '[pve]:2222' }],
  ])
})
