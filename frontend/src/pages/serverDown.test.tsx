import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { AxiosError } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import api from '../api/client'
import { useAppStore } from '../store/appStore'

// Every page, with a server that refuses everything: it must neither crash nor invent anything.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
Element.prototype.scrollIntoView = () => {}
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }))
HTMLCanvasElement.prototype.getContext = () => null
vi.stubGlobal('WebSocket', class { close() {} send() {} })

const CLUSTER = { id: 'c1', name: 'Mon cluster', host: '10.9.8.7', status: 'connected' as const }
// Names found in the former demo data
const INVENTED = /nginx|postgres|k8s-|pve-?0\d|dev-ubuntu|backup-agent|Docker Swarm|web-prod|alice@|UPID:/i
// Pages whose text is documentation: the names there are examples
const DOCS = ['ApiDocs', 'TechDocs', 'Prometheus']
// Read nothing before the user asks, or only static content
const IDLE = ['AddCluster', 'ApiDocs', 'Assistant', 'LogViewer', 'Login', 'Migration', 'MultiTerminal',
  'NodeMaintenance', 'Prometheus', 'TechDocs', 'Terminal', 'TerraformExport', 'TotpSetup', 'VmYaml']
// Known defect (TODO 3.10): these hide the failure. This list may only shrink.
const HIDES_FAILURE = ['BackupCalendar', 'ClientPortal', 'ConfigDrift', 'Heatmap', 'HypervisorOverview',
  'OidcSettings', 'Runbooks', 'Settings', 'SlaOverview', 'SshKeyInventory', 'SslCerts']
const SILENT = [...IDLE, ...HIDES_FAILURE]

const pages = Object.entries(import.meta.glob<{ default: React.ComponentType }>('./*.tsx'))
  .map(([path, load]) => [path.slice(2, -4), load] as const)
  .filter(([name]) => !name.includes('.test'))

let root: Root
let host: HTMLElement
const originalAdapter = api.defaults.adapter

beforeEach(() => {
  useAppStore.setState({ clusters: [CLUSTER], selectedCluster: null, toasts: [] })
  api.defaults.adapter = async config => {
    const response = { status: 502, statusText: '', data: { error: 'SSH refusé' }, headers: {}, config }
    throw new AxiosError('502', 'ERR', config, null, response)
  }
  vi.stubGlobal('fetch', async () => { throw new Error('down') })
  host = document.createElement('div')
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  api.defaults.adapter = originalAdapter
})

const show = (Page: React.ComponentType) => act(async () => root.render(
  <MemoryRouter initialEntries={['/p/c1/qemu/100']}>
    <Routes><Route path="/p/:clusterId/:vmType/:vmid" element={<Page />} /></Routes>
  </MemoryRouter>))
const checkNothingInvented = (name: string) => {
  if (!DOCS.includes(name)) expect(host.textContent).not.toMatch(INVENTED)
}

it.each(pages)('%s reports the failure and invents nothing', async (name, load) => {
  await show((await load()).default)
  await act(async () => { await new Promise(r => setTimeout(r, 20)) })
  checkNothingInvented(name)
  const reported = host.querySelector('[role=alert]') !== null || useAppStore.getState().toasts.length > 0
    || /SSH refusé|impossible/i.test(host.textContent ?? '')
  expect(reported).toBe(!SILENT.includes(name))
})

it.each(pages)('%s survives without any cluster', async (name, load) => {
  useAppStore.setState({ clusters: [] })
  await show((await load()).default)
  checkNothingInvented(name)
})
