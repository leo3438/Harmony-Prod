import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '../../api/client'
import type { Vm } from '../../api/types'
import { useAppStore } from '../../store/appStore'
import { MigrationWizard } from './MigrationWizard'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const VM = { cluster_id: 'src', node: 'n1', type: 'qemu', vmid: 100, name: 'web' } as Vm
let root: Root
let host: HTMLElement
let sent: Record<string, any>
const originalAdapter = api.defaults.adapter

beforeEach(() => {
  const cluster = { host: 'h', status: 'connected' as const }
  useAppStore.setState({ clusters: [{ ...cluster, id: 'src', name: 'Source' }, { ...cluster, id: 'dst', name: 'Arrivée' }] })
  sent = {}
  api.defaults.adapter = async config => {
    if (config.data) sent[config.url!] = JSON.parse(config.data)
    const storage = { type: 'dir', avail: 1e9, total: 2e9, shared: false }
    const data = {
      '/migration/target-options': {
        nodes: ['n2', 'n3'], bridges: ['vmbr0', 'vmbr1'],
        storages: [{ ...storage, storage: 'pour-vm', content: 'images' }, { ...storage, storage: 'pour-ct', content: 'rootdir' }],
      },
      '/migration/preflight': { ok: true, checks: [], suggested_dst_vmid: 205 },
      '/migration/start': { job_id: 'j1', status: 'pending' },
    }[config.url!]
    return { status: 200, statusText: '', data, headers: {}, config }
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root.render(<MigrationWizard initialVm={VM} />))
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  api.defaults.adapter = originalAdapter
})

const button = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === label)!
const click = (label: string) => act(async () => button(label).click())
const field = (label: string) => [...host.querySelectorAll('label')].find(l => l.textContent?.startsWith(label))!
  .parentElement!.querySelector('select, input') as HTMLSelectElement | HTMLInputElement
const fill = (label: string, value: string) => act(async () => {
  const el = field(label)
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
})

async function chooseTarget() {
  await click('Suivant')
  await fill('Cluster destination', 'dst')
  await fill('Noeud destination', 'n3')
  await fill('Stockage destination', 'pour-vm')
}

it('asks for the network bridge instead of choosing one', async () => {
  await chooseTarget()
  expect(button('Suivant').disabled).toBe(true)
  await fill('Pont réseau', 'vmbr1')
  await click('Suivant')
  await fill('Limite de débit (Mio/s)', '100')
  await click('Vérifier')
  expect(sent['/migration/preflight']).toMatchObject({ dst_node: 'n3', dst_bridge: 'vmbr1' })
  await click('Lancer la migration')
  expect(sent['/migration/start']).toMatchObject({ dst_node: 'n3', dst_bridge: 'vmbr1', dst_vmid: 205, bwlimit: 100 })
})

it('offers the storages that fit the guest', async () => {
  await chooseTarget()
  expect(field('Stockage destination').textContent).toContain('pour-vm')
  expect(field('Stockage destination').textContent).not.toContain('pour-ct')
})

it('forgets the bridge when the node changes', async () => {
  await chooseTarget()
  await fill('Pont réseau', 'vmbr1')
  await fill('Noeud destination', 'n2')
  expect(field('Pont réseau').value).toBe('')
})
