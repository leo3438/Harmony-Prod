import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import type { InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '../../api/client'
import { useAppStore } from '../../store/appStore'
import { useAuthStore } from '../../store/authStore'
import Alerts from './Alerts'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: Root
let host: HTMLElement
let requests: { method?: string; url?: string; data?: unknown }[]
let events: unknown[] = []
const originalAdapter = api.defaults.adapter

const CHANNELS = [
  { id: 'mail', type: 'email', config: { to: 'ops@exemple.fr', password: '***' }, enabled: 1 },
  { id: 'tg', type: 'telegram', config: { bot_token: '***', chat_id: '42' }, enabled: 1 },
]
const RULE = {
  id: 'r1', name: 'CPU haut', cluster_id: 'c1', node: null, metric: 'cpu', threshold: 90,
  severity: 'critical', webhook_type: 'generic', enabled: 0, created_at: '2026-01-01',
  duration_minutes: 5, channel_ids: ['tg'],
}

function serve(role: 'admin' | 'viewer') {
  useAuthStore.setState({ user: { username: 'u', role } as never })
  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    requests.push({ method: config.method, url: config.url, data: config.data && JSON.parse(config.data) })
    const data = config.url === '/alerts/rules' && config.method === 'get' ? { rules: [RULE] }
      : config.url === '/alerts/events' ? { events }
      : config.url === '/notifications/channels' ? { channels: CHANNELS }
      : { rule: { ...RULE, ...JSON.parse(config.data ?? '{}') } }
    return { status: 200, statusText: '', data, headers: {}, config }
  }
}

beforeEach(() => {
  requests = []
  events = []
  useAppStore.setState({ toasts: [], clusters: [{ id: 'c1', name: 'pve' }] as never })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  api.defaults.adapter = originalAdapter
})

const button = (text: string) => [...host.querySelectorAll('button')].find(b => b.textContent?.includes(text))!

it('shows the duration and the channels of a rule', async () => {
  serve('admin')
  await act(async () => root.render(<MemoryRouter><Alerts /></MemoryRouter>))
  expect(host.textContent).toContain('CPU > 90% pendant 5 min')
  expect(host.textContent).toContain('Telegram (42)')
})

it('saves the duration and the chosen channels, and keeps a disabled rule disabled', async () => {
  serve('admin')
  await act(async () => root.render(<MemoryRouter><Alerts /></MemoryRouter>))
  await act(async () => (host.querySelector('[title="Modifier"]') as HTMLElement).click())
  const boxes = [...host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')]
  expect(boxes.map(b => [b.parentElement!.textContent, b.checked]))
    .toEqual([['E-mail (ops@exemple.fr)', false], ['Telegram (42)', true]])
  await act(async () => boxes[0].click())
  const select = host.querySelector<HTMLSelectElement>('select[aria-label="Pendant"]')!
  await act(async () => {
    select.value = '15'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await act(async () => button('Enregistrer').click())
  const put = requests.find(r => r.method === 'put')!
  expect(put).toMatchObject({ url: '/alerts/rules/r1', data: { duration_minutes: 15, channel_ids: ['tg', 'mail'], enabled: false } })
})

it('does not ask for the channels with a read-only account', async () => {
  serve('viewer')
  await act(async () => root.render(<MemoryRouter><Alerts /></MemoryRouter>))
  expect(requests.map(r => r.url)).not.toContain('/notifications/channels')
  expect(host.textContent).toContain('CPU haut')
})

const choose = async (label: string, value: string) => {
  const input = host.querySelector<HTMLInputElement | HTMLSelectElement>(`[aria-label="${label}"]`)!
  await act(async () => {
    const proto = input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}

it('creates a rule that watches one machine, on processor or memory only', async () => {
  serve('admin')
  await act(async () => root.render(<MemoryRouter><Alerts /></MemoryRouter>))
  await act(async () => button('Nouvelle règle').click())
  const metrics = () => [...host.querySelectorAll('select')].find(s => s.textContent?.includes('CPU'))!
  expect([...metrics().options].map(o => o.value)).toEqual(['cpu', 'mem', 'disk', 'swap'])
  await act(async () => button('Machines').click())
  expect([...metrics().options].map(o => o.value)).toEqual(['cpu', 'mem'])
  await choose('Machine', 'vm101')
  const name = host.querySelector<HTMLInputElement>('input[placeholder^="ex"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name, 'CPU web')
    name.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => button('Créer la règle').click())
  const post = requests.find(r => r.method === 'post')!
  expect(post).toMatchObject({ url: '/alerts/rules', data: { name: 'CPU web', target: 'vm', vmid: '101', metric: 'cpu' } })
})

it('says which machine an alert is about, and on which node and cluster', async () => {
  events = [{ id: 'e1', rule_id: 'r1', rule_name: 'CPU web', cluster_id: 'c1', node: 'pve2', vmid: '101',
    vm_name: 'web', metric: 'cpu', value: 95, threshold: 90, severity: 'warning', status: 'active',
    fired_at: '2026-12-15 10:00:00', resolved_at: null }]
  serve('admin')
  await act(async () => root.render(<MemoryRouter><Alerts /></MemoryRouter>))
  expect(host.textContent).toContain('web (101) sur pve2 · pve')
  expect(host.textContent).toContain('pve · Tous les nœuds')
})
