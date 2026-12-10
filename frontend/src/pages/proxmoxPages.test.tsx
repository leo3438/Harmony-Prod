import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { AxiosError } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import api from '../api/client'
import { useAppStore } from '../store/appStore'
import Ceph from './Ceph'
import CreateVmWizard from './CreateVmWizard'
import EventWebhooks from './EventWebhooks'
import NetworkManager from './NetworkManager'
import Pools from './Pools'
import Templates from './Templates'

// Webhooks, pools, templates, network and Ceph call routes the server really has.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const CALL = '/clusters/c1'
let root: Root
let host: HTMLElement
let replies: Record<string, unknown>
let sent: string[]
const originalAdapter = api.defaults.adapter

beforeEach(() => {
  useAppStore.setState({ clusters: [{ id: 'c1', name: 'Mon cluster', host: 'h', status: 'connected' }], selectedCluster: null, toasts: [] })
  sent = []
  replies = {
    [`get ${CALL}/nodes`]: { data: [{ node: 'n1', status: 'online' }, { node: 'n2', status: 'online' }] },
    [`get ${CALL}/vms`]: { vms: [{ vmid: 100, name: 'ma-vm', type: 'lxc', node: 'n2', status: 'running' }] },
  }
  api.defaults.adapter = async config => {
    const key = `${config.method} ${config.url}`
    if (config.method !== 'get') sent.push(`${key} ${config.data ?? ''}`.trim())
    const response = { status: 200, statusText: '', data: replies[key], headers: {}, config }
    if (key in replies) return response
    throw new AxiosError('404', 'ERR', config, null, { ...response, status: 404, data: { error: `absent : ${key}` } })
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  api.defaults.adapter = originalAdapter
  vi.restoreAllMocks()
})

const show = (Page: React.ComponentType, state?: unknown) => act(async () => root.render(
  <MemoryRouter initialEntries={[{ pathname: '/', state }]}>
    <Routes><Route path="/" element={<Page />} /><Route path="/create-vm" element={<CreateVmWizard />} /></Routes>
  </MemoryRouter>))
const text = () => document.body.textContent ?? ''
const click = (el: Element | null | undefined) => act(async () => (el as HTMLElement).click())
const button = (label: string) => [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === label || b.title === label)
const type = (placeholder: string, value: string) => act(async () => {
  const el = document.querySelector(`input[placeholder^="${placeholder}"]`)!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})

const HOOK = { id: 'w1', name: 'mon-hook', url: 'https://x.fr/JETON', events: ['vm.start'], webhook_type: 'slack', enabled: true, created_at: '' }

it('creates a webhook once an event is chosen', async () => {
  replies['get /event-webhooks'] = []
  replies['post /event-webhooks'] = HOOK
  await show(EventWebhooks)
  await click(button('Nouveau webhook'))
  await type('Mon webhook', 'mon-hook')
  await type('https://', 'https://x.fr')
  expect((button('Créer') as HTMLButtonElement).disabled).toBe(true)
  await click(host.querySelector('input[type=checkbox]'))
  replies['get /event-webhooks'] = [HOOK]
  await click(button('Créer'))
  expect(sent[0]).toMatch(/^post \/event-webhooks .*"events":\["vm.start"\]/)
  expect(text()).toContain('mon-hook')
  expect(text()).not.toContain('JETON')
})

it('switches off, tests and deletes a webhook', async () => {
  replies['get /event-webhooks'] = [HOOK]
  replies['patch /event-webhooks/w1'] = { ...HOOK, enabled: false }
  replies['post /event-webhooks/w1/test'] = { ok: true }
  replies['delete /event-webhooks/w1'] = {}
  await show(EventWebhooks)
  await click(button('Désactiver'))
  expect(text()).toContain('inactif')
  await click(button('Tester'))
  await click(button('Supprimer'))
  expect(sent).toEqual(['patch /event-webhooks/w1 {"enabled":false}', 'post /event-webhooks/w1/test', 'delete /event-webhooks/w1'])
  expect(text()).not.toContain('mon-hook')
})

it('adds VMs to a pool and takes them out', async () => {
  const pool = `${CALL}/pools/prod`
  replies[`get ${CALL}/pools`] = [{ poolid: 'prod', members: 1 }]
  replies[`get ${pool}`] = { poolid: 'prod', vms: [{ vmid: 100, name: 'ma-vm', type: 'lxc' }] }
  replies[`put ${pool}`] = {}
  await show(Pools)
  expect(text()).toContain('1 VM')
  await click(button('Voir les VM'))
  expect(text()).toContain('ma-vm')
  await type('100', '101, 102')
  await click(button('Ajouter'))
  await click(button('Retirer du pool'))
  expect(sent).toEqual([`put ${pool} {"vms_add":[101,102]}`, `put ${pool} {"vms_del":[100]}`])
})

it('creates a pool on the cluster shown', async () => {
  replies[`get ${CALL}/pools`] = []
  replies[`post ${CALL}/pools`] = {}
  await show(Pools)
  await click(button('Créer pool'))
  await type('mon-pool', 'neuf')
  await click(button('Créer'))
  expect(sent).toEqual([`post ${CALL}/pools {"poolid":"neuf"}`])
})

const RESOURCES = {
  isos: [{ volid: 'nas:iso/a.iso', name: 'a.iso', size: 1e9, storage: 'nas' }],
  templates: [{ volid: 'nas:vztmpl/deb.tar.zst', name: 'deb.tar.zst', size: 1e8, storage: 'nas' }],
  storages: [], bridges: [], next_vmid: 123, errors: ['lent : délai dépassé'],
}

it.each([
  ['Images ISO', 'Créer une VM', 'a.iso'],
  ['Templates CT', 'Créer un conteneur', 'deb.tar.zst'],
])('opens the wizard with the image of "%s"', async (tab, action, name) => {
  replies[`get ${CALL}/provision/resources?node=n1`] = RESOURCES
  replies[`get ${CALL}/provision/resources`] = RESOURCES
  await show(Templates)
  expect(text()).toContain('lent : délai dépassé')
  await click(button(tab))
  await click(button(action))
  await click(button('Suivant'))
  expect(text()).toContain(name)
  expect((button('Suivant') as HTMLButtonElement).disabled).toBe(false)
})

it('reads the network of a VM on its own node', async () => {
  const node = { iface: 'vmbr0', type: 'bridge', active: 1, autostart: 1 }
  replies[`get ${CALL}/nodes/n1/networks`] = [node]
  replies[`get ${CALL}/vms/lxc/100/networks`] = [{ key: 'net0', model: 'veth', mac: 'AA:BB', bridge: 'vmbr1', raw: 'x' }]
  const get = vi.spyOn(api, 'get')
  await show(NetworkManager)
  expect(text()).toContain('vmbr0')
  await click(button('Charger'))
  expect(text()).toContain('vmbr1')
  expect(get).toHaveBeenCalledWith(`${CALL}/vms/lxc/100/networks`, { params: { node: 'n2' } })
})

it('adds up the Ceph placement groups and shows its disks', async () => {
  replies[`get ${CALL}/ceph/status`] = {
    health: { status: 'HEALTH_WARN' },
    pgmap: { num_pgs: 12, bytes_used: 1, bytes_avail: 1, bytes_total: 2, pgs_by_state: [
      { state_name: 'active+clean', count: 4 }, { state_name: 'active+clean+scrubbing', count: 3 },
      { state_name: 'active+undersized+degraded', count: 5 }] },
    osdmap: { num_osds: 1, num_up_osds: 1, num_in_osds: 1 },
  }
  replies[`get ${CALL}/ceph/pools`] = [{ pool: 'mes-vms', size: 3, pg_num: 12, used: 1, used_pct: 25 }]
  replies[`get ${CALL}/ceph/osds`] = [{ id: 0, name: 'osd.0', host: 'n1', status: 'up', weight: 1, used_pct: 42 }]
  await show(Ceph)
  expect(text()).toMatch(/PGs actifs7.*PGs dégradés5/)
  for (const shown of ['HEALTH_WARN', 'mes-vms', '25%', 'osd.0', '42%']) expect(text()).toContain(shown)
})

it('tells when Ceph is not installed', async () => {
  await show(Ceph)
  expect(host.querySelector('[role=alert]')?.textContent).toContain('absent')
})
