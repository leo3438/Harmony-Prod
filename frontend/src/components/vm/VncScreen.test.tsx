import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import api from '../../api/client'
import ConsoleTab from '../../pages/machines/ConsoleTab'
import VncConsole from '../../pages/machines/VncConsole'
import { useAppStore } from '../../store/appStore'
import { consoleUrl } from './VncScreen'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const { screens } = vi.hoisted(() => ({ screens: [] as any[] }))
vi.mock('@novnc/novnc', () => ({
  // jsdom cannot draw a screen
  default: class extends EventTarget {
    closed = false; cad = 0; pasted = ''
    constructor(public target: HTMLElement, public channel: unknown, public options: any) { super(); screens.push(this) }
    disconnect() { this.closed = true }
    focus() {}
    sendCtrlAltDel() { this.cad++ }
    clipboardPasteFrom(text: string) { this.pasted = text }
  },
}))

class Socket {
  static all: Socket[] = []
  closed = false
  binaryType = 'blob'
  onmessage?: (e: object) => void; onclose?: () => void
  constructor(public url: string) { Socket.all.push(this) }
  close() { this.closed = true }
}

const TARGET = { clusterId: 'c 1', vmType: 'qemu', vmid: 100, node: 'n&1' }
const originalAdapter = api.defaults.adapter
let root: Root
let host: HTMLElement
const socket = () => Socket.all[Socket.all.length - 1]
const vnc = () => screens[screens.length - 1]
const say = (msg: object) => act(async () => socket().onmessage!({ data: JSON.stringify(msg) }))
const event = (name: string, detail?: object) => act(async () => { vnc().dispatchEvent(new CustomEvent(name, { detail })) })
const alertText = () => host.querySelector('[role=alert]')?.textContent
const button = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === label)!
const open = () => act(async () => root.render(
  <MemoryRouter initialEntries={[consoleUrl(TARGET)]}><ConsoleTab /></MemoryRouter>))

beforeEach(() => {
  vi.stubGlobal('WebSocket', Socket)
  Socket.all = []
  screens.length = 0
  useAppStore.setState({ toasts: [] })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  api.defaults.adapter = originalAdapter
})

it('shows the screen, on the address of the page', async () => {
  await open()
  expect(socket().url).toBe(`${window.location.origin.replace('http', 'ws')}/api/clusters/c%201/vms/qemu/100/vncws?node=n%261`)
  expect(socket().binaryType).toBe('arraybuffer')
  await say({ type: 'ready', password: 'ticket' })
  expect(vnc().channel).toBe(socket())
  expect(vnc().options.credentials).toEqual({ password: 'ticket' })
  await event('connect')
  expect(host.textContent).toContain('Connecté')
  await act(async () => button('Ctrl+Alt+Suppr').click())
  expect(vnc().cad).toBe(1)
})

it('follows https', async () => {
  vi.stubGlobal('location', { origin: 'https://harmony.exemple.fr' })
  await open()
  expect(socket().url).toMatch(/^wss:\/\/harmony\.exemple\.fr\//)
  vi.unstubAllGlobals()
})

it('tells why Harmony refuses', async () => {
  await open()
  await say({ type: 'error', message: 'Cluster non connecté' })
  await act(async () => socket().onclose!())
  expect(alertText()).toBe('Cluster non connecté')
})

it('tells when the server cannot be reached', async () => {
  await open()
  await act(async () => socket().onclose!())
  expect(alertText()).toContain('perdue ou refusée')
})

it.each([
  [[], "fermée avant de s'afficher"],
  [['securityfailure'], 'mot de passe'],
  [['connect'], 'Console déconnectée'],
])('tells how the console ended after %j', async (before, reason) => {
  await open()
  await say({ type: 'ready', password: 'x' })
  for (const name of before) await event(name)
  await event('disconnect')
  expect(alertText()).toContain(reason)
})

it('reconnects with a new ticket and closes the old screen', async () => {
  await open()
  await say({ type: 'ready', password: 'x' })
  const old = vnc()
  await act(async () => button('Reconnecter').click())
  expect(old.closed).toBe(true)
  expect(Socket.all).toHaveLength(2)
  await act(async () => { old.dispatchEvent(new CustomEvent('disconnect')) })
  expect(alertText()).toBeUndefined()
})

it('closes the connection when leaving', async () => {
  await open()
  await act(async () => root.render(null))
  expect(socket().closed).toBe(true)
})

it('offers running VMs only', async () => {
  useAppStore.setState({ clusters: [{ id: 'c1', name: 'Mon cluster', host: 'h', status: 'connected' }], selectedCluster: null })
  const vm = { type: 'qemu', node: 'n1', status: 'running' }
  api.defaults.adapter = async config => ({
    status: 200, statusText: '', headers: {}, config,
    data: { vms: [{ ...vm, vmid: 99, name: 'arretee', status: 'stopped' }, { ...vm, vmid: 100, name: 'allumee' }] },
  })
  await act(async () => root.render(<MemoryRouter><VncConsole /></MemoryRouter>))
  expect(host.textContent).toContain('allumee')
  expect(host.textContent).not.toContain('arretee')
  expect(host.querySelector('a')!.getAttribute('href')).toBe('/console?cluster=c1&type=qemu&vmid=100&node=n1')
})
