import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '../../api/client'
import { useAppStore } from '../../store/appStore'
import { useAuthStore } from '../../store/authStore'
import Dashboard from './Dashboard'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const now = Math.floor(Date.now() / 1000)
const CLUSTERS = [
  { id: 'c1', name: 'prod', host: '10.0.0.1', status: 'connected' },
  { id: 'c2', name: 'lab', host: '10.0.30.2', status: 'error', status_msg: 'délai dépassé' },
]
const vm = (vmid: number, name: string, status: string) =>
  ({ vmid, name, status, node: 'n1', type: 'qemu', cpu: 0, maxcpu: 1, mem: 0, maxmem: 1, disk: 0, maxdisk: 1, uptime: 0 })
let replies: Record<string, unknown>
let posted: string[]
let root: Root
let host: HTMLElement
const originalAdapter = api.defaults.adapter

beforeEach(() => {
  posted = []
  replies = {
    '/clusters': CLUSTERS,
    '/clusters/c1/nodes': { data: [{ node: 'n1', status: 'online', cpu: 0.5, maxcpu: 4, mem: 1, maxmem: 4, disk: 0, maxdisk: 1, uptime: 1 }] },
    '/clusters/c1/vms': { vms: [vm(104, 'web-01', 'running'), vm(101, 'gitea', 'running'), vm(140, 'mail', 'stopped')] },
    '/clusters/c1/storages': { nodes: ['n1'], storages: [{ storage: 's', type: 'dir', total: 100, used: 90, active: 1, enabled: 1, _node: 'n1', _shared: false }] },
    '/clusters/c1/nodes/n1/tasks': { tasks: [
      { upid: 'U1', node: 'n1', type: 'vzdump', id: '101', user: 'root@pam', starttime: now - 3600, status: "ERROR: storage 'pbs-01' is not online" },
      { upid: 'U2', node: 'n1', type: 'vzdump', id: '104', user: 'root@pam', starttime: now - 3600, status: 'OK' },
      { upid: 'U3', node: 'n1', type: 'vzdump', id: '140', user: 'root@pam', starttime: now - 3 * 86400, status: 'ERROR: old' }] },
    '/alerts/events': [],
    '/ssl-certs': [{ id: 's1', name: 'site', domain: 'exemple.fr', expires_at: new Date(Date.now() + 5 * 86400000).toISOString() },
      { id: 's2', name: 'loin', domain: 'loin.fr', expires_at: new Date(Date.now() + 90 * 86400000).toISOString() }],
    '/audit': { entries: [
      { id: 2, ts: '2026-12-14 10:00:00', method: 'POST', path: '/api/clusters/c1/vms/qemu/104/action', status: 200, username: 'arnaud', body_summary: '{"action": "reboot"}' },
      { id: 1, ts: '2026-12-14 09:00:00', method: 'POST', path: '/api/auth/login', status: 200, username: 'arnaud', body_summary: '' }] },
    '/clusters/c2/ping': { ok: false, msg: 'toujours rien' },
  }
  api.defaults.adapter = async config => {
    if (config.method === 'post') posted.push(config.url ?? '')
    const data = replies[config.url ?? '']
    if (data === undefined) throw new Error(`pas de réponse pour ${config.url}`)
    return { status: 200, statusText: '', data, headers: {}, config }
  }
  useAppStore.setState({ clusters: CLUSTERS as never, selectedCluster: null, toasts: [] })
  useAuthStore.setState({ user: { username: 'admin', role: 'admin' } as never, token: 't' })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  api.defaults.adapter = originalAdapter
})

const show = () => act(async () => root.render(<MemoryRouter><Dashboard /></MemoryRouter>))

it('sums up the clusters in one sentence', async () => {
  await show()
  expect(host.textContent).toContain('Deux clusters, un nœud. 2 machines sur 3 sont en marche. Le cluster lab ne répond pas.')
})

it('lists what needs attention: failed backups of the last day and unreachable clusters', async () => {
  await show()
  const text = host.textContent!
  expect(text).toContain("La sauvegarde de gitea (101) a échoué : ERROR: storage 'pbs-01' is not online.")
  expect(text).not.toContain('ERROR: old')
  expect(text).toContain("Le cluster lab ne répond pas à l'adresse 10.0.30.2 : délai dépassé.")
  expect(text).toContain('Le certificat de exemple.fr expire dans 5 jours.')
  expect(text).not.toContain('loin.fr')
  expect(text).toContain('À traiter 3')
})

it('tests the connection again and says why it still fails', async () => {
  await show()
  const button = [...host.querySelectorAll('button')].find(b => b.textContent === 'Tester la connexion')!
  await act(async () => button.click())
  expect(posted).toContain('/clusters/c2/ping')
  expect(host.textContent).toContain('Toujours injoignable : toujours rien')
  expect(host.textContent).toContain('Réessayer')
})

it('shows the storage in orange from 85 %, and the real activity without logins', async () => {
  await show()
  expect(host.textContent).toContain('90\u00a0%')
  expect(host.textContent).toContain('Redémarrage')
  expect(host.textContent).toContain('web-01 (104)')
  expect(host.textContent).not.toContain('auth/login')
})

it('says when nothing needs attention, and when alerts cannot be read', async () => {
  replies['/clusters/c1/nodes/n1/tasks'] = { tasks: [] }
  replies['/ssl-certs'] = []
  useAppStore.setState({ clusters: [CLUSTERS[0]] as never })
  replies['/clusters'] = [CLUSTERS[0]]
  delete replies['/alerts/events']
  await show()
  expect(host.textContent).toContain("Rien à traiter pour l'instant.")
  expect(host.textContent).toContain('Non lu : alertes : ')
})
