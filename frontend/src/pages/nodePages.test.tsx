import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import api from '../api/client'
import { useAppStore } from '../store/appStore'
import CronManager from './nodes/CronManager'
import HwHealth from './nodes/HwHealth'
import LogAggregation from './monitoring/LogAggregation'
import LogViewer from './monitoring/LogViewer'
import PackageInventory from './nodes/PackageInventory'
import PatchManager from './nodes/PatchManager'
import PortScanner from './network/PortScanner'
import ProcessMonitor from './nodes/ProcessMonitor'
import SystemdServices from './nodes/SystemdServices'
import UnixUsers from './access/UnixUsers'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
Element.prototype.scrollIntoView = () => {}

const CLUSTER = { id: 'c1', name: 'Mon cluster', host: '10.9.8.7', status: 'connected' as const }
const NODES = [{ node: 'n1', status: 'online' }, { node: 'n2', status: 'online' }]
const INVENTED = /nginx|postgres|redis|fail2ban|pve-?0\d|deploy|alice|docker|QEMU VM 100/

let root: Root
let host: HTMLElement
let calls: InternalAxiosRequestConfig[]
const originalAdapter = api.defaults.adapter

/** The nodes answer; any other read gives `reply(url)`, or a 502 when it is undefined. */
function server(reply: (url: string, config: InternalAxiosRequestConfig) => unknown) {
  api.defaults.adapter = async config => {
    calls.push(config)
    const url = config.url ?? ''
    const data = url === '/clusters/c1/nodes' ? NODES : await reply(url, config)
    if (data !== undefined) return { status: 200, statusText: '', data, headers: {}, config }
    const response = { status: 502, statusText: '', data: { error: 'SSH refusé' }, headers: {}, config }
    throw new AxiosError('502', 'ERR', { ...config, headers: new AxiosHeaders() }, null, response)
  }
}
const show = (page: React.ReactNode) =>
  act(async () => root.render(<MemoryRouter>{page}</MemoryRouter>))
const button = (label: string) =>
  [...host.querySelectorAll('button')].find(b => b.textContent === label || b.title === label)!
const click = (label: string) => act(async () => button(label).click())

beforeEach(() => {
  calls = []
  useAppStore.setState({ clusters: [CLUSTER], selectedCluster: null, toasts: [] })
  host = document.createElement('div')
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  api.defaults.adapter = originalAdapter
  vi.useRealTimers()
})

const PAGES = { CronManager, HwHealth, LogAggregation, PackageInventory, PatchManager,
  PortScanner, ProcessMonitor, SystemdServices, UnixUsers }

it.each(Object.entries(PAGES))('%s shows the error and nothing invented', async (_, Page) => {
  server(() => undefined)
  await show(<Page />)
  expect(host.querySelector('[role=alert]')?.textContent).toContain('SSH refusé')
  expect(host.textContent).not.toMatch(INVENTED)
})

const ROWS: [string, React.ComponentType, unknown, string][] = [
  ['ports', PortScanner, { ports: [{ port: 4321, proto: 'tcp', state: 'LISTEN', service: '', pid: null, process: '', address: '*', suspicious: false }], scanned_at: '2026-01-01' }, '4321'],
  ['processes', ProcessMonitor, [{ pid: 9, name: 'mon-prog', user: 'root', cpu: 1, mem: 1, vsz: 0, rss: 0, state: 'S', cmd: 'x' }], 'mon-prog'],
  ['systemd', SystemdServices, [{ name: 'mon-service', status: 'active', enabled: true }], 'mon-service'],
  ['packages', PackageInventory, [{ name: 'mon-paquet', version: '1', arch: '', section: '', upgrade: null, security: false }], 'mon-paquet'],
  ['unix-users', UnixUsers, [{ username: 'bob', uid: 1, gid: 1, shell: '', home: '', sudo: false, locked: false, last_login: null }], 'bob'],
  ['crons', CronManager, [{ id: '1', node: 'n1', user: 'root', schedule: '@daily', command: '/bin/ma-tache' }], '/bin/ma-tache'],
]
it.each(ROWS)('%s shows what the node answers', async (_, Page, data, text) => {
  server(() => data)
  await show(<Page />)
  expect(host.textContent).toContain(text)
  expect(host.querySelector('[role=alert]')).toBeNull()
})

it('never shows the data of the previous node', async () => {
  server(url => url.endsWith('/n1') ? ROWS[3][2] : new Promise(() => {}))
  await show(<PackageInventory />)
  expect(host.textContent).toContain('mon-paquet')
  await click('n2')
  expect(host.textContent).not.toContain('mon-paquet')
})

it('a late answer does not replace a newer one', async () => {
  let late = (_: unknown) => {}
  server(url => url.endsWith('/n1') ? new Promise(r => { late = r }) : [{ ...(ROWS[3][2] as object[])[0], name: 'du-n2' }])
  await show(<PackageInventory />)
  await click('n2')
  await act(async () => late(ROWS[3][2]))
  expect(host.textContent).toContain('du-n2')
  expect(host.textContent).not.toContain('mon-paquet')
})

it('tells why a service action failed', async () => {
  server((_, c) => c.method === 'get' ? ROWS[2][2] : undefined)
  await show(<SystemdServices />)
  await click('stop')
  expect(useAppStore.getState().toasts[0].message).toContain('SSH refusé')
})

it('a node that cannot be read is not up to date', async () => {
  server(() => ({ nodes: [{ node: 'n1', packages: [], error: 'Nœud hors ligne' }] }))
  await show(<PatchManager />)
  expect(host.textContent).toContain('Nœud hors ligne')
  expect(host.textContent).not.toContain('Nœud à jour')
})

it('the VM log waits for a VMID, then shows its error', async () => {
  server(() => undefined)
  await show(<LogViewer />)
  expect(calls.some(c => c.url?.endsWith('/logs'))).toBe(false)
  const input = host.querySelector<HTMLInputElement>('input[placeholder=VMID]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '7')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(calls[calls.length - 1].url).toBe('/clusters/c1/nodes/n1/qemu/7/logs')
  expect(host.querySelector('[role=alert]')?.textContent).toContain('SSH refusé')
  expect(host.textContent).not.toMatch(INVENTED)
})

const CRONS = [
  { id: 'a1', node: 'n1', user: 'root', schedule: '0 3 * * *', command: '/bin/save', editable: true },
  { id: 'b2', node: 'n1', user: 'root', schedule: '0 1 * * *', command: '/bin/sys', editable: false }]

it('changes and deletes a cron task of an account, not of /etc/crontab', async () => {
  server((_url, config) => config.method === 'get' ? CRONS : {})
  await show(<CronManager />)
  expect(host.querySelectorAll('button[title=Modifier]')).toHaveLength(1)
  expect(host.textContent).toContain('/etc/crontab')
  await click('Modifier')
  const input = host.querySelector('input[aria-label=Horaire]') as HTMLInputElement
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '30 2 * * *')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click('Enregistrer')
  const put = calls.find(c => c.method === 'put')!
  expect(put.url).toBe('/crons/c1/n1/root/a1')
  expect(JSON.parse(put.data)).toEqual({ schedule: '30 2 * * *', command: '/bin/save' })
  await click('Supprimer')
  await click('Oui')
  expect(calls.find(c => c.method === 'delete')!.url).toBe('/crons/c1/n1/root/a1')
})

it('shows why a cron task was not changed', async () => {
  server((_url, config) => config.method === 'get' ? CRONS : undefined)
  await show(<CronManager />)
  await click('Supprimer')
  await click('Oui')
  expect(useAppStore.getState().toasts.map(t => t.message)).toContain('Tâche non supprimée : SSH refusé')
})
