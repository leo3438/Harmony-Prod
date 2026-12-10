import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SshTerminal } from './SshTerminal'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })

const { screens } = vi.hoisted(() => ({ screens: [] as any[] }))
vi.mock('@xterm/xterm/css/xterm.css', () => ({}))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} } }))
vi.mock('@xterm/xterm', () => ({
  // jsdom cannot draw a terminal
  Terminal: class {
    cols = 90; rows = 25; text = ''; disposed = false
    type!: (data: string) => void
    resize!: (size: object) => void
    constructor() { screens.push(this) }
    loadAddon() {} open() {} focus() {} attachCustomKeyEventHandler() {}
    reset() { this.text = '' }
    write(data: string) { this.text += data }
    onData(f: any) { this.type = f }
    onResize(f: any) { this.resize = f }
    dispose() { this.disposed = true }
  },
}))

class Socket {
  static OPEN = 1
  static all: Socket[] = []
  readyState = 1
  sent: any[] = []
  closed = false
  onopen?: () => void; onmessage?: (e: object) => void; onclose?: () => void
  constructor(public url: string) { Socket.all.push(this) }
  send(raw: string) { this.sent.push(JSON.parse(raw)) }
  close() { this.closed = true; this.readyState = 3 }
  receive(msg: object) { act(() => this.onmessage!({ data: JSON.stringify(msg) })) }
  drop() { act(() => { this.readyState = 3; this.onclose!() }) }
}

let root: Root
let host: HTMLElement
const screen = () => screens[screens.length - 1]
const socket = () => Socket.all[Socket.all.length - 1]
const field = (label: string) => host.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement
const fill = (label: string, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(label), value)
  field(label).dispatchEvent(new Event('input', { bubbles: true }))
})

function connect() {
  fill('Hôte', '10.0.0.1')
  fill('Mot de passe', 's3cret&?')
  act(() => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  act(() => socket().onopen!())
}

beforeEach(() => {
  vi.stubGlobal('WebSocket', Socket)
  Socket.all = []
  host = document.createElement('div')
  root = createRoot(host)
  act(() => root.render(<SshTerminal />))
})
afterEach(() => act(() => root.unmount()))

it('keeps the password out of the address', () => {
  connect()
  expect(socket().url).toBe(`${window.location.origin.replace('http', 'ws')}/api/terminal/ssh`)
  expect(socket().sent).toEqual([{ host: '10.0.0.1', port: 22, username: 'root', password: 's3cret&?', cols: 90, rows: 25 }])
})

it('forgets the password once sent', () => {
  connect()
  socket().drop()
  expect(field('Mot de passe').value).toBe('')
})

it('speaks the same protocol as the backend', () => {
  connect()
  socket().receive({ type: 'connected' })
  expect(host.textContent).toContain('root@10.0.0.1')
  socket().receive({ type: 'output', data: 'prêt$ ' })
  expect(screen().text).toBe('prêt$ ')
  screen().type('\x03')
  screen().resize({ cols: 120, rows: 40 })
  expect(socket().sent.slice(1)).toEqual([{ type: 'input', data: '\x03' }, { type: 'resize', cols: 120, rows: 40 }])
})

it.each([
  [{ type: 'error', message: 'mot de passe refusé' }, 'mot de passe refusé'],
  [{ type: 'closed' }, 'Session terminée'],
  [null, 'perdue ou refusée'],
])('never simulates a session (%o)', (msg, expected) => {
  connect()
  if (msg) socket().receive(msg)
  socket().drop()
  expect(host.querySelector('[role=alert]')!.textContent).toContain(expected)
  expect(field('Hôte')).toBeTruthy()
  expect(screen().text).toBe('')
})

it('ignores a session left behind', () => {
  connect()
  const old = socket()
  act(() => [...host.querySelectorAll('button')].find(b => b.textContent === 'Déconnecter')!.click())
  expect(old.closed).toBe(true)
  connect()
  old.receive({ type: 'output', data: 'ancien' })
  old.drop()
  expect(screen().text).toBe('')
  expect(host.querySelector('[role=alert]')).toBeNull()
})

it('closes everything when leaving the page', () => {
  connect()
  act(() => root.unmount())
  expect(socket().closed).toBe(true)
  expect(screen().disposed).toBe(true)
  root = createRoot(host)
})
