import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '../../api/client'
import { useAppStore } from '../../store/appStore'
import { useAuthStore } from '../../store/authStore'
import VirtualMachines, { upFor } from './VirtualMachines'
import { ToastContainer } from '../../components/ui/ToastContainer'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const vm = (vmid: number, name: string, status: string, extra = {}) =>
  ({ vmid, name, status, node: 'n1', type: 'qemu', cpu: 0.1, maxcpu: 2, mem: 1, maxmem: 2 ** 31, disk: 0, maxdisk: 1, uptime: 7200, ...extra })
let posts: { url: string; body: Record<string, unknown> }[]
let root: Root
let host: HTMLElement
const originalAdapter = api.defaults.adapter

beforeEach(() => {
  posts = []
  useAppStore.setState({ selectedCluster: null, toasts: [], clusters: [
    { id: 'c1', name: 'prod', host: 'h', status: 'connected' },
    { id: 'c2', name: 'garons', host: 'h', status: 'connected' },
    { id: 'c3', name: 'lab', host: 'h', status: 'error' },
  ] })
  useAuthStore.setState({ user: { username: 'admin', role: 'admin' } as never, token: 't' })
  api.defaults.adapter = async config => {
    const url = config.url ?? ''
    if (config.method === 'post') {
      const body = JSON.parse(config.data)
      posts.push({ url, body })
      const results = body.vms.map((v: { vmid: number }) => v.vmid === 120 ? { vmid: 120, ok: false, error: 'verrouillée' } : { vmid: v.vmid, ok: true })
      return { status: 200, statusText: '', data: { results }, headers: {}, config }
    }
    const data = url === '/clusters/c1/vms'
      ? { vms: [vm(104, 'web-01', 'running', { tags: 'prod;web' }), vm(140, 'mail', 'stopped'), vm(9000, 'modèle', 'stopped', { template: 1 })] }
      : { vms: [vm(120, 'nextcloud', 'running'), vm(130, 'pause', 'paused')] }
    return { status: 200, statusText: '', data, headers: {}, config }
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

const show = () => act(async () => root.render(<MemoryRouter><VirtualMachines /><ToastContainer /></MemoryRouter>))
const rows = () => [...host.querySelectorAll('tbody th')].map(th => th.textContent)
const button = (text: string) => [...host.querySelectorAll('button')].find(b => b.textContent === text)!
const typeFilter = async (text: string) => {
  const input = host.querySelector('input[type=text]') as HTMLInputElement
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  await act(async () => { set.call(input, text); input.dispatchEvent(new Event('input', { bubbles: true })) })
}

it('lists the machines of every cluster, without templates, and names the silent ones', async () => {
  await show()
  expect(rows()).toEqual(['mail VM', 'nextcloud VM', 'pause VM', 'web-01 VM'])
  expect(host.textContent).toContain('Les machines du cluster lab ne sont pas listées : le cluster ne répond pas.')
  expect(host.textContent).toContain('Toutes 4')
  expect(host.textContent).toContain('En pause 1')
})

it('filters by state, by name or by tag', async () => {
  await show()
  await act(async () => button('Arrêtées 1').click())
  expect(rows()).toEqual(['mail VM'])
  await act(async () => button('Toutes 4').click())
  await typeFilter('PROD')
  expect(rows()).toEqual(['web-01 VM'])
})

it('asks before restarting several machines, then sends one request per cluster', async () => {
  await show()
  const boxes = [...host.querySelectorAll('tbody input[type=checkbox]')] as HTMLInputElement[]
  await act(async () => { boxes[1].click(); boxes[3].click() }) // nextcloud (c2), web-01 (c1)
  expect(host.textContent).toContain('2 machines sélectionnées')
  await act(async () => button('Redémarrer').click())
  expect(posts).toEqual([])
  expect(host.textContent).toContain('Redémarrer 2 machines ?')
  await act(async () => button('Redémarrer').click())
  expect(posts.map(p => [p.url, p.body.action])).toEqual([['/clusters/c1/vms/bulk-action', 'reboot'], ['/clusters/c2/vms/bulk-action', 'reboot']])
  expect(host.textContent).toContain('Redémarrage lancé pour 1 machine.')
  expect(host.textContent).toContain('Non fait pour nextcloud : verrouillée')
})

it('names the snapshot it takes', async () => {
  await show()
  await act(async () => (host.querySelector('tbody input[type=checkbox]') as HTMLInputElement).click())
  await act(async () => button('Créer un snapshot').click())
  expect(String(posts[0].body.snap_name)).toMatch(/^groupe-\d{8}-\d{4}$/)
})

it('offers no selection to a read-only account', async () => {
  useAuthStore.setState({ user: { username: 'lecteur', role: 'viewer' } as never })
  await show()
  expect(host.querySelectorAll('input[type=checkbox]')).toHaveLength(0)
})

it('says how long a machine has been on', () => {
  expect(upFor(12 * 86400 + 5)).toBe('12 jours')
  expect(upFor(3 * 3600)).toBe('3 heures')
  expect(upFor(90)).toBe('1 min')
})
