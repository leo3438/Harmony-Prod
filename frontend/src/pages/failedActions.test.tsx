import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { AxiosError } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '../api/client'
import { useAppStore } from '../store/appStore'
import ApiKeys from './ApiKeys'
import LiveMigration from './LiveMigration'
import NodeMaintenance from './NodeMaintenance'
import Pools from './Pools'
import Reports from './Reports'
import VmDetail from './VmDetail'
import VmYaml from './VmYaml'

// A refused action must say so, and change nothing on screen.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const VMS = [
  { vmid: 100, name: 'ma-vm', type: 'qemu', status: 'running', node: 'n1', cpu: 0.5, mem: 1024, maxmem: 2048 },
  { vmid: 200, name: 'ailleurs', type: 'qemu', status: 'running', node: 'n2', cpu: 0, mem: 0, maxmem: 1 },
]
let root: Root
let host: HTMLElement
let replies: Record<string, unknown>
const originalAdapter = api.defaults.adapter

beforeEach(() => {
  useAppStore.setState({ clusters: [{ id: 'c1', name: 'Mon cluster', host: 'h', status: 'connected' }], selectedCluster: null, toasts: [] })
  replies = {
    'get /clusters/c1/nodes': { data: [{ node: 'n1', status: 'online' }, { node: 'n2', status: 'online' }] },
    'get /clusters/c1/vms': { vms: VMS },
  }
  // Anything that is not listed is refused
  api.defaults.adapter = async config => {
    const data = replies[`${config.method} ${config.url}`]
    const response = { status: 200, statusText: '', data, headers: {}, config }
    if (data !== undefined) return response
    throw new AxiosError('502', 'ERR', config, null, { ...response, status: 502, data: { error: 'Refusé par Proxmox' } })
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  api.defaults.adapter = originalAdapter
})

const show = (Page: React.ComponentType) => act(async () => root.render(
  <MemoryRouter initialEntries={['/p/c1/qemu/100']}>
    <Routes><Route path="/p/:clusterId/:vmType/:vmid" element={<Page />} /></Routes>
  </MemoryRouter>))
const text = () => document.body.textContent ?? ''
const click = (el: Element | null | undefined) => act(async () => (el as HTMLElement).click())
const button = (label: string) => [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === label)
const choose = (el: Element, value: string) => act(async () => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
})
const toasts = () => useAppStore.getState().toasts.map(t => `${t.type} ${t.message}`).join('\n')
const expectOnlyErrors = () => {
  expect(toasts()).toContain('Refusé par Proxmox')
  expect(toasts()).not.toContain('success')
}

it('keeps a pool that could not be deleted', async () => {
  replies['get /clusters/c1/pools'] = [{ poolid: 'mon-pool' }]
  await show(Pools)
  await click(host.querySelector('.lucide-trash2, .lucide-trash-2')?.closest('button'))
  expectOnlyErrors()
  expect(text()).toContain('mon-pool')
})

it('shows no secret for an API key that was not created', async () => {
  replies['get /auth/api-keys'] = { api_keys: [] }
  replies['get /auth/rbac/roles'] = { roles: [] }
  await show(ApiKeys)
  await click(button('Créer une clé'))
  await choose([...host.querySelectorAll('input')].pop()!, 'ma-cle')
  await click(button('Créer'))
  expectOnlyErrors()
  expect(text()).not.toMatch(/hmy_|copiez/i)
})

it('reports a migration that did not start', async () => {
  await show(LiveMigration)
  await click(button('Migrer'))
  expectOnlyErrors()
  expect(text()).not.toContain('Migration lancée')
})

it.each([
  [{}, 'Migration autorisée'],
  [{ not_allowed_nodes: { n2: { unavailable_storages: ['local-lvm'] } } }, 'Migration bloquée'],
])('reads what Proxmox says about the target (%j)', async (raw, verdict) => {
  replies['get /clusters/c1/vms/qemu/100/migrate/check'] = { allowed: true, raw }
  await show(LiveMigration)
  await click(button('Vérifier'))
  expect(text() + toasts()).toContain(verdict)
})

it('previews the VMs really on the node put in maintenance', async () => {
  replies['get /clusters/c1/nodes/n1/maintenance'] = null
  replies['get /clusters/c1/maintenance/sessions'] = []
  await show(NodeMaintenance)
  await choose(host.querySelectorAll('select')[0], 'c1')
  await choose(host.querySelectorAll('select')[1], 'n1')
  await click(button('Démarrer maintenance'))
  expect(text()).toContain('VM 100 ma-vm')
  expect(text()).not.toContain('ailleurs')
})

it('does not call a node operational when its state cannot be read', async () => {
  await show(NodeMaintenance)
  await choose(host.querySelectorAll('select')[0], 'c1')
  await choose(host.querySelectorAll('select')[1], 'n1')
  expect(text()).toContain('Refusé par Proxmox')
  expect(text()).not.toContain('Opérationnel')
})

it('shows no VM when it cannot be read', async () => {
  await show(VmDetail)
  expect(host.querySelector('[role=alert]')?.textContent).toContain('Refusé par Proxmox')
  expect(button('Démarrer')).toBeUndefined()
})

it('shows real figures in reports', async () => {
  replies['get /clusters/c1/reports/vms'] = { vms: VMS }
  await show(Reports)
  expect(text()).toContain('ma-vm')
  expect(text()).toContain('50.0%')
})

it('offers no dry run, which used to deploy for real', async () => {
  await show(VmYaml)
  await click(button('Import'))
  expect(text()).not.toMatch(/dry-run/i)
})
