import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { AxiosError } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../api/client'
import { useAppStore } from '../store/appStore'
import { FirewallDrawer } from '../components/vm/FirewallDrawer'
import ApiKeys from './ApiKeys'
import ChangeLog from './ChangeLog'
import DrPlan from './DrPlan'
import SlaOverview from './SlaOverview'
import Heatmap from './Heatmap'
import LiveMigration from './LiveMigration'
import NodeMaintenance from './NodeMaintenance'
import OidcSettings from './OidcSettings'
import Pools from './Pools'
import Reports from './Reports'
import Runbooks from './Runbooks'
import SshKeyInventory from './SshKeyInventory'
import SslCerts from './SslCerts'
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
  await click(host.querySelector('button[aria-label=Supprimer]'))
  expectOnlyErrors()
  expect(text()).toContain('mon-pool')
})

it('shows no secret for an API key that was not created', async () => {
  replies['get /auth/api-keys'] = { api_keys: [] }
  await show(ApiKeys)
  await click(button('Créer une clé'))
  await choose([...host.querySelectorAll('input')].pop()!, 'ma-cle')
  await click(button('Créer'))
  expectOnlyErrors()
  expect(text()).not.toMatch(/harmony_|copiez/i)
})

it('reports a migration that did not start', async () => {
  await show(LiveMigration)
  await click(button('Migrer'))
  expectOnlyErrors()
  expect(text()).not.toContain('Migration lancée')
})

it.each([
  [[], 'Migration autorisée'],
  [['n2 : stockages absents sur la cible (local-lvm)'], 'Migration bloquée'],
])('shows the verdict of the server on the target (%j)', async (reasons, verdict) => {
  replies['get /clusters/c1/vms/qemu/100/migrate/check'] = {
    allowed: reasons.length === 0, reasons, warnings: [], running: true, local_disks: [], local_resources: [] }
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

it.each([
  ['SslCerts', SslCerts, { id: 'x', name: 'mon-cert', domain: 'd', expires_at: '2099-01-01' }],
  ['SshKeyInventory', SshKeyInventory, { id: 'x', name: 'ma-cle', vm_name: '', fingerprint: '', username: 'root' }],
])('%s keeps what could not be deleted', async (_, Page, row) => {
  const refuse = api.defaults.adapter as any
  api.defaults.adapter = async config => config.method === 'get'
    ? { status: 200, statusText: '', data: [row], headers: {}, config } : refuse(config)
  await show(Page)
  await click([...host.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === 'Supprimer'))
  expectOnlyErrors()
  expect(text()).toContain(row.name)
})

it('does not open an unreadable runbook, which saving would empty', async () => {
  replies['get /runbooks'] = [{ id: 'x', title: 'mon-runbook', category: 'general', tags: '', description: '', content: '' }]
  await show(Runbooks)
  await click([...host.querySelectorAll('button')].find(b => b.textContent?.includes('mon-runbook')))
  await click([...host.querySelectorAll('button')].find(b => b.textContent?.includes('Modifier') || b.getAttribute('aria-label') === 'Modifier'))
  expectOnlyErrors()
  expect(button('Sauvegarder')).toBeUndefined()
})

it('does not offer to overwrite SSO settings it could not read', async () => {
  await show(OidcSettings)
  expect(text()).toContain('Refusé par Proxmox')
  expect(button('Sauvegarder')).toBeUndefined()
})

it('reports SSO settings that were not saved', async () => {
  replies['get /auth/oidc/config'] = { enabled: 0, provider_name: 'custom', client_id: '', client_secret: '', discovery_url: '', redirect_uri: '', button_label: '' }
  await show(OidcSettings)
  await click(button('Sauvegarder'))
  expectOnlyErrors()
  expect(text()).not.toContain('Sauvegardé !')
})

it('does not call a firewall disabled when it cannot be read', async () => {
  const vm = { ...VMS[0], cluster_id: 'c1' } as any
  await show(() => <FirewallDrawer vm={vm} onClose={() => {}} />)
  expect(text()).toContain('Refusé par Proxmox')
  expect(text()).not.toMatch(/désactivé|trafic est autorisé/)
})

it('names the cluster whose nodes cannot be read', async () => {
  useAppStore.setState({ clusters: [...useAppStore.getState().clusters, { id: 'c2', name: 'En panne', host: 'h', status: 'error' }] })
  replies['get /clusters/c1/nodes'] = { data: [{ node: 'n1', status: 'online', cpu: 0, maxcpu: 1, mem: 0, maxmem: 1 }] }
  await show(Heatmap)
  expect(text()).toContain('En panne : Refusé par Proxmox')
  expect(text()).toContain('n1')
})

describe('change log', () => {
  const CHANGE = { id: 'x', ts: '2026-07-01T10:00:00+00:00', title: 'Migration', category: 'deploy', severity: 'low', cluster_id: 'c1' }
  const del = () => act(async () => host.querySelector<HTMLButtonElement>('[title="Supprimer Migration"]')!.click())

  it('asks before deleting, and keeps the entry if refused', async () => {
    replies['get /changes'] = [CHANGE]
    await show(ChangeLog)
    expect(host.textContent).toContain('Mon cluster')
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await del()
    expect(useAppStore.getState().toasts).toEqual([])
    ask.mockReturnValue(true)
    await del()
    expect(useAppStore.getState().toasts[0].message).toContain('non supprimé')
    expect(host.textContent).toContain('Migration')
    ask.mockRestore()
  })
})

describe('disaster recovery plan', () => {
  const PLAN = { id: 'p', name: 'Reprise', priority: 'high', rto_minutes: 60, rpo_minutes: 60, steps: '', vm_names: 'web', description: '', responsible: '', last_tested: null, test_result: null, test_details: [], created_at: '' }
  const press = (label: string) => act(async () => [...host.querySelectorAll('button')].find(b => b.textContent?.includes(label))!.click())
  const open = async () => { replies['get /dr-plans'] = [PLAN]; await show(DrPlan); await press('Reprise') }
  const last = () => useAppStore.getState().toasts.slice(-1)[0]

  it('reports what the check found', async () => {
    await open()
    replies['post /dr-plans/p/test'] = { ...PLAN, last_tested: '2026-07-01T10:00:00+00:00', test_result: 'fail', test_details: [{ vm: 'web', ok: false, message: 'Aucune sauvegarde utilisable' }] }
    await press('Contrôler')
    expect(last().type).toBe('error')
    expect(host.textContent).toContain('Aucune sauvegarde utilisable')
    expect(host.textContent).toContain('Contrôle échoué')
  })

  it('does not call a plan checked when the server refused', async () => {
    await open()
    await press('Contrôler')
    expect(last().message).toContain('Contrôle impossible')
    expect(host.textContent).not.toContain('Sauvegardes OK')
  })
})

it('availability: machines that are always off do not count in the average', async () => {
  const row = { cluster_id: 'c1', vm_name: 'web', downtime_min: 0, incidents: 0, last_down: null, measured_min: 300, always_down: false }
  replies['get /sla'] = [{ ...row, vmid: 1, uptime_pct: 99.5 }, { ...row, vmid: 2, vm_name: 'eteinte', uptime_pct: 0, downtime_min: 300, always_down: true }]
  await show(SlaOverview)
  expect(host.textContent).toContain('Uptime moyen99.50%')
  expect(host.textContent).toContain('toujours arrêtée')
  expect(host.textContent).toContain('Mon cluster')
  expect(host.textContent).toContain('5 h')
})
