import { act } from 'react'
import { AxiosError } from 'axios'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '../../api/client'
import { useAppStore } from '../../store/appStore'
import { CommandPalette } from './CommandPalette'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
Element.prototype.scrollIntoView = () => {}

let root: Root
let host: HTMLElement
const originalAdapter = api.defaults.adapter

beforeEach(() => {
  useAppStore.setState({
    clusters: [{ id: 'c1', name: 'Prod', host: 'h', status: 'connected' }, { id: 'c2', name: 'Test', host: 'h', status: 'connected' }],
    commandPaletteOpen: true, vms: {}, toasts: [],
  })
  api.defaults.adapter = async config => {
    if (config.url === '/clusters/c2/vms') {
      throw new AxiosError('x', '502', undefined, undefined,
        { status: 502, data: { error: 'injoignable' }, statusText: '', headers: {}, config })
    }
    const data = config.url === '/clusters/c1/vms' ? { vms: [{ vmid: 7, name: 'web', node: 'n1', type: 'qemu' }] } : []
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

const type = async (text: string) => {
  const input = document.querySelector('input')!
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  await act(async () => { set.call(input, text); input.dispatchEvent(new Event('input', { bubbles: true })) })
}
const lines = () => [...document.querySelectorAll('[role=dialog] button[data-idx]')].map(b => b.textContent)

it('names the clusters the search could not read', async () => {
  await act(async () => root.render(<MemoryRouter><CommandPalette /></MemoryRouter>))
  expect(document.body.textContent).toContain('Recherche incomplète, non lu : Test : injoignable')
  await type('web')
  expect(document.body.textContent).toContain('web')
})

it('finds pages outside the menu, without accents', async () => {
  await act(async () => root.render(<MemoryRouter><CommandPalette /></MemoryRouter>))
  await type('coffre')
  expect(lines()).toContain('Coffre des identifiantsPage')
  await type('noeuds')
  expect(lines()[0]).toBe('NœudsPage')
})

it('finds a machine by its number and says what it is', async () => {
  await act(async () => root.render(<MemoryRouter><CommandPalette /></MemoryRouter>))
  await type('7')
  expect(lines()).toContain('webMachine 7, Prod')
})

it('says when nothing matches', async () => {
  await act(async () => root.render(<MemoryRouter><CommandPalette /></MemoryRouter>))
  await type('zzzz')
  expect(document.body.textContent).toContain('Rien ne correspond à « zzzz »')
})
