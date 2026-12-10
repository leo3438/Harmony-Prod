import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import api from '../api/client'
import { ClusterGate } from '../components/layout/ClusterGate'
import { useAppStore } from '../store/appStore'
import Dashboard from './Dashboard'
import Heatmap from './Heatmap'
import HypervisorOverview from './HypervisorOverview'
import Nodes from './Nodes'
import Topology from './Topology'
import VirtualMachines from './VirtualMachines'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
vi.stubGlobal('WebSocket', class { close() {} })

const CLUSTER = { id: 'c1', name: 'Mon cluster', host: '10.9.8.7', status: 'connected' as const }
// Names found in the former demo data
const INVENTED = /nginx|postgres|k8s|pve-?0\d|dev-ubuntu|backup-agent|192\.168\.|vCenter|Docker Swarm|Production/

let root: Root
let host: HTMLElement
const originalAdapter = api.defaults.adapter

/** Answers with `reply(url)`, or fails like a dead server when it returns undefined. */
function server(reply: (url: string) => unknown) {
  api.defaults.adapter = async config => {
    const data = reply(config.url ?? '')
    if (data === undefined) throw new Error('down')
    return { status: 200, statusText: '', data, headers: {}, config }
  }
}
const show = (page: React.ReactNode) =>
  act(async () => root.render(<MemoryRouter>{page}</MemoryRouter>))

beforeEach(() => {
  useAppStore.setState({ clusters: [CLUSTER], selectedCluster: null, toasts: [] })
  host = document.createElement('div')
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  api.defaults.adapter = originalAdapter
})

const PAGES = { Dashboard, VirtualMachines, Nodes, Topology, Heatmap, HypervisorOverview }

it.each(Object.entries(PAGES))('%s invents nothing when the server is down', async (_, Page) => {
  server(() => undefined)
  await show(<Page />)
  expect(host.textContent).not.toMatch(INVENTED)
})

it.each(Object.entries(PAGES))('%s invents nothing without any cluster', async (_, Page) => {
  useAppStore.setState({ clusters: [] })
  server(() => undefined)
  await show(<Page />)
  expect(host.textContent).not.toMatch(INVENTED)
})

it('tells when the VM list cannot be loaded', async () => {
  server(() => undefined)
  await show(<VirtualMachines />)
  expect(useAppStore.getState().toasts.map(t => t.message)).toContain('Impossible de charger les VM')
})

it('shows the real VMs', async () => {
  const vm = { vmid: 1, name: 'ma-vm', type: 'qemu', status: 'running', node: 'n1', cluster_id: 'c1',
    cpu: 0, maxcpu: 1, mem: 0, maxmem: 1, disk: 0, maxdisk: 1, uptime: 0 }
  server(url => url.endsWith('/vms') ? { vms: [vm] } : {})
  await show(<VirtualMachines />)
  expect(host.textContent).toContain('ma-vm')
})

it('shows the pages once the clusters are known', async () => {
  useAppStore.setState({ clusters: [] })
  server(() => [CLUSTER])
  await show(<ClusterGate>page</ClusterGate>)
  expect(host.textContent).toBe('page')
  expect(useAppStore.getState().clusters).toEqual([CLUSTER])
})

it('keeps an empty cluster list empty', async () => {
  server(() => [])
  await show(<ClusterGate>page</ClusterGate>)
  expect(useAppStore.getState().clusters).toEqual([])
})

it('announces that clusters cannot be loaded, then retries', async () => {
  server(() => undefined)
  await show(<ClusterGate>page</ClusterGate>)
  expect(host.textContent).toContain('Impossible de charger les clusters')
  expect(useAppStore.getState().clusters).toEqual([])
  server(() => [CLUSTER])
  await act(async () => host.querySelector('button')!.click())
  expect(host.textContent).toBe('page')
})
