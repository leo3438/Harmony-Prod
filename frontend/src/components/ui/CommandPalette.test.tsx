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

it('names the clusters the search could not read', async () => {
  await act(async () => root.render(<MemoryRouter><CommandPalette /></MemoryRouter>))
  const text = document.body.textContent
  expect(text).toContain('Recherche incomplète, non lu : Test : injoignable')
  expect(text).toContain('web')
})
