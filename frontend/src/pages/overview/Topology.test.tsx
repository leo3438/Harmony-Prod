import { act, StrictMode } from 'react'
import { AxiosError } from 'axios'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import api from '../../api/client'
import { useAppStore } from '../../store/appStore'
import Topology from './Topology'

// A topology that cannot be read says why, once, and does not look like an empty cluster.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })

let root: Root
let host: HTMLElement
const originalAdapter = api.defaults.adapter

beforeEach(() => {
  useAppStore.setState({ clusters: [{ id: 'c1', name: 'Prod', host: 'h', status: 'connected' }], selectedCluster: null, toasts: [] })
  api.defaults.adapter = async config => {
    throw new AxiosError('x', '502', undefined, undefined,
      { status: 502, data: { error: 'cluster injoignable' }, statusText: '', headers: {}, config })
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

it('shows the reason once, even when React runs effects twice', async () => {
  await act(async () => root.render(<StrictMode><MemoryRouter><Topology /></MemoryRouter></StrictMode>))
  const text = host.textContent ?? ''
  expect(text.match(/cluster injoignable/g)).toHaveLength(1)
  expect(text).not.toContain('Aucun nœud')
  expect(useAppStore.getState().toasts).toHaveLength(0)
})

it('says when there is no cluster to show', async () => {
  useAppStore.setState({ clusters: [] })
  await act(async () => root.render(<MemoryRouter><Topology /></MemoryRouter>))
  expect(host.textContent).toContain('Aucun cluster ajouté')
})
