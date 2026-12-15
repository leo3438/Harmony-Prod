import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '../../api/client'
import { useAppStore } from '../../store/appStore'
import VmYaml from './VmYaml'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: Root
let host: HTMLElement
let replies: Record<string, unknown>
let sent: string[]
const originalAdapter = api.defaults.adapter

beforeEach(() => {
  useAppStore.setState({ clusters: [{ id: 'c1', name: 'Prod', host: 'h', status: 'connected' }], selectedCluster: null, toasts: [] })
  sent = []
  replies = {}
  api.defaults.adapter = async config => {
    const key = `${config.method} ${config.url}`
    sent.push(key)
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

const button = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === label)!
const click = (label: string) => act(async () => button(label).click())
const type = (text: string) => act(async () => {
  const area = host.querySelector('textarea:not([readonly])') as HTMLTextAreaElement
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, text)
  area.dispatchEvent(new Event('input', { bubbles: true }))
})
const CHECK = 'post /clusters/c1/vms/import-yaml/check'
const IMPORT = 'post /clusters/c1/vms/import-yaml'

it('deploys only after a good simulation of the same text', async () => {
  replies[CHECK] = { ready: true, plan: [{ name: 'api', type: 'qemu', node: 'n1', vmid: 102, problems: [], warnings: [] }] }
  replies[IMPORT] = { results: [{ name: 'api', vmid: 102, node: 'n1', upid: 'UPID:x' }] }
  await act(async () => root.render(<MemoryRouter><VmYaml /></MemoryRouter>))
  await click('Importer')
  expect(button('Déployer').disabled).toBe(true)
  await click('Simuler')
  expect(sent).not.toContain(IMPORT)
  expect(host.textContent).toContain('Prêt : 1 machine(s) à créer.')
  await type('vms: []')  // changed after the simulation
  expect(button('Déployer').disabled).toBe(true)
  await click('Simuler')
  await click('Déployer')
  expect(sent).toContain(IMPORT)
  expect(host.textContent).toContain('création lancée (VMID 102) sur n1')
})

it('shows what blocks the import', async () => {
  replies[CHECK] = { ready: false, plan: [{ name: 'api', type: 'qemu', node: 'n1', vmid: 102, problems: ['Pont réseau vmbr9 absent de n1'], warnings: [] }] }
  await act(async () => root.render(<MemoryRouter><VmYaml /></MemoryRouter>))
  await click('Importer')
  await click('Simuler')
  expect(host.textContent).toContain('Pont réseau vmbr9 absent de n1')
  expect(button('Déployer').disabled).toBe(true)
})
