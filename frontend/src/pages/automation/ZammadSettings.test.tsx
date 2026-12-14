import { act } from 'react'
import { AxiosError } from 'axios'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '../../api/client'
import { useAppStore } from '../../store/appStore'
import ZammadSettings from './ZammadSettings'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: Root
let host: HTMLElement
const originalAdapter = api.defaults.adapter

beforeEach(() => {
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

it('does not show unreadable tickets as no ticket', async () => {
  api.defaults.adapter = async config => {
    if (config.url === '/zammad/tickets') {
      throw new AxiosError('x', '502', undefined, undefined,
        { status: 502, data: { error: 'Zammad : HTTP 401 : token invalide' }, statusText: '', headers: {}, config })
    }
    return { status: 200, statusText: '', data: { url: 'https://z', enabled: true }, headers: {}, config }
  }
  await act(async () => root.render(<MemoryRouter><ZammadSettings /></MemoryRouter>))
  expect(host.textContent).toContain('Lecture impossible : Zammad : HTTP 401 : token invalide')
  expect(host.textContent).not.toContain('Aucun ticket ouvert')
})

it('gives the result of the connection test in a toast', async () => {
  api.defaults.adapter = async config => {
    const data = config.url === '/zammad/test' ? { success: false, message: 'HTTP 401 : token invalide' }
      : config.url === '/zammad/tickets' ? [] : { url: 'https://z', enabled: true }
    return { status: 200, statusText: '', data, headers: {}, config }
  }
  await act(async () => root.render(<MemoryRouter><ZammadSettings /></MemoryRouter>))
  const test = [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Tester la connexion'))!
  await act(async () => test.click())
  expect(useAppStore.getState().toasts.map(t => `${t.type} ${t.message}`)).toEqual(['error HTTP 401 : token invalide'])
  expect(host.textContent).not.toContain('token invalide')
})
