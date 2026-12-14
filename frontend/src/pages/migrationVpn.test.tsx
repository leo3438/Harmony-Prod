import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '../api/client'
import { useAppStore } from '../store/appStore'
import LiveMigration from './machines/LiveMigration'
import WireGuard from './network/WireGuard'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: Root
let host: HTMLElement
let replies: Record<string, unknown>
let sent: Record<string, any>
const originalAdapter = api.defaults.adapter

beforeEach(() => {
  useAppStore.setState({ clusters: [{ id: 'c1', name: 'Prod', host: 'h', status: 'connected' }], selectedCluster: null, toasts: [] })
  sent = {}
  replies = {
    'get /clusters/c1/nodes': { data: [{ node: 'n1', status: 'online' }, { node: 'n2', status: 'online' }] },
    'get /clusters/c1/vms': { vms: [{ vmid: 100, name: 'db', type: 'qemu', node: 'n1', status: 'running' }] },
    'get /credentials': [],
  }
  api.defaults.adapter = async config => {
    const key = `${config.method} ${config.url}`
    if (config.data) sent[key] = JSON.parse(config.data)
    return { status: 200, statusText: '', data: replies[key] ?? null, headers: {}, config }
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

const show = (Page: React.ComponentType) => act(async () => root.render(<MemoryRouter><Page /></MemoryRouter>))
const button = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === label)!
const click = (label: string) => act(async () => button(label).click())
const choose = (select: HTMLSelectElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, value)
  select.dispatchEvent(new Event('change', { bubbles: true }))
})

it('shows why Proxmox refuses the target', async () => {
  replies['get /clusters/c1/vms/qemu/100/migrate/check'] = {
    allowed: false, reasons: ['n2 : stockages absents sur la cible (local-zfs)'],
    warnings: ['Disques locaux : ils seront copiés'], running: true, local_disks: [], local_resources: [] }
  await show(LiveMigration)
  await click('Vérifier')
  expect(host.textContent).toContain('Migration bloquée')
  expect(host.textContent).toContain('n2 : stockages absents sur la cible (local-zfs)')
  expect(host.textContent).toContain('Disques locaux : ils seront copiés')
  expect(host.textContent).not.toContain('Migration autorisée')
})

const SERVER = { id: 's', cluster_id: 'c1', node: 'n1', public_key: 'k'.repeat(43) + '=', ssh_host: '10.0.0.5',
  ssh_user: 'root', port: 51820, subnet: '10.8.0.0/24', dns: '1.1.1.1', status: 'active' }

it('changes the WireGuard server in place', async () => {
  replies['get /clusters/c1/nodes/n1/wireguard/status'] = { installed: true, server: SERVER, active_peers: 2 }
  replies['get /clusters/c1/nodes/n1/wireguard/peers'] = []
  replies['post /clusters/c1/nodes/n1/wireguard/setup'] = SERVER
  await show(WireGuard)
  const [cluster, node] = [...host.querySelectorAll('select')]
  await choose(cluster, 'c1')
  await choose(node, 'n1')
  expect(host.textContent).not.toContain('Installer & Configurer')
  await click('Modifier la configuration')
  await click('Appliquer')
  expect(sent['post /clusters/c1/nodes/n1/wireguard/setup']).toEqual({
    ssh_host: '10.0.0.5', ssh_user: 'root', ssh_password: '', port: 51820, subnet: '10.8.0.0/24', dns: '1.1.1.1' })
  expect(host.textContent).not.toContain('Appliquer')
})
