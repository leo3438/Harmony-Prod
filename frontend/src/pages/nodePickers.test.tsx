import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '../api/client'
import { useAppStore } from '../store/appStore'
import AnsibleRunner from './automation/AnsibleRunner'
import Capacity from './machines/Capacity'
import SdnManager from './network/SdnManager'
import CronManager from './nodes/CronManager'
import PackageInventory from './nodes/PackageInventory'
import ProcessMonitor from './nodes/ProcessMonitor'
import SystemdServices from './nodes/SystemdServices'

// Le choix d'un nœud, d'une vue ou d'une période passe par le sélecteur commun (6.8).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: Root
let host: HTMLElement
let asked: string[]
const originalAdapter = api.defaults.adapter

beforeEach(() => {
  useAppStore.setState({ clusters: [{ id: 'c1', name: 'pve', host: 'h', status: 'connected' }] as never, selectedCluster: null, toasts: [] })
  asked = []
  api.defaults.adapter = async config => {
    asked.push(config.url ?? '')
    const data = config.url === '/clusters/c1/nodes' ? [{ node: 'n1', status: 'online' }, { node: 'n2', status: 'online' }]
      : config.url?.includes('/capacity') ? null
      : /^\/(systemd|processes|packages|crons)\//.test(config.url ?? '') ? []
      : { playbooks: [], jobs: [], zones: [], vnets: [] }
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

const show = (Page: React.ComponentType) => act(async () => root.render(<MemoryRouter><Page /></MemoryRouter>))
const group = (label: string) => host.querySelector(`[role=group][aria-label="${label}"]`)!
const options = (label: string) => [...group(label).querySelectorAll('button')]
const pressed = (label: string) => options(label).find(b => b.getAttribute('aria-pressed') === 'true')?.textContent
const pick = (label: string, text: string) =>
  act(async () => options(label).find(b => b.textContent === text)!.click())

it.each([
  ['SystemdServices', SystemdServices, '/systemd/c1/n2'],
  ['ProcessMonitor', ProcessMonitor, '/processes/c1/n2'],
  ['PackageInventory', PackageInventory, '/packages/c1/n2'],
  ['Capacity', Capacity, '/clusters/c1/capacity?node=n2&timeframe=week'],
])('%s picks its node with the selector', async (_, Page, url) => {
  await show(Page)
  expect(options('Nœud').map(b => b.textContent)).toEqual(['n1', 'n2'])
  expect(pressed('Nœud')).toBe('n1')
  await pick('Nœud', 'n2')
  expect(pressed('Nœud')).toBe('n2')
  expect(asked).toContain(url)
})

it('cron jobs can be read on every node or on one', async () => {
  await show(CronManager)
  expect(options('Nœud').map(b => b.textContent)).toEqual(['Tous les nœuds', 'n1', 'n2'])
  await pick('Nœud', 'n1')
  expect(asked).toContain('/crons/c1?node=n1')
})

it('capacity is read over 7 or 30 days', async () => {
  await show(Capacity)
  await pick('Période', '30 jours')
  expect(asked).toContain('/clusters/c1/capacity?node=n1&timeframe=month')
})

it.each([
  ['AnsibleRunner', AnsibleRunner, ['Playbooks 0', 'Exécutions 0']],
  ['SdnManager', SdnManager, ['Zones', 'VNets']],
])('%s switches its view with the selector, in French', async (_, Page, labels) => {
  await show(Page)
  expect(options('Vue').map(b => b.textContent)).toEqual(labels)
  await pick('Vue', labels[1])
  expect(pressed('Vue')).toBe(labels[1])
  expect(host.textContent).not.toMatch(/\bJobs?\b/)
})
