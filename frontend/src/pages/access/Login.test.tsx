import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { AxiosError } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '../../api/client'
import { useAuthStore } from '../../store/authStore'
import Login from './Login'
import { ToastContainer } from '../../components/ui/ToastContainer'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: Root
let host: HTMLElement
let replies: Record<string, [number, unknown]>
let calls: string[]
const originalAdapter = api.defaults.adapter

beforeEach(() => {
  useAuthStore.getState().clearAuth()
  calls = []
  replies = { 'get /auth/oidc/status': [200, { enabled: false, button_label: '' }] }
  api.defaults.adapter = async config => {
    const call = `${config.method} ${config.url}`
    calls.push(call)
    const [status, data] = replies[call] ?? [404, {}]
    const response = { status, statusText: '', data, headers: {}, config }
    if (status < 400) return response
    throw new AxiosError('refused', 'ERR', config, null, response)
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  window.history.replaceState(null, '', '/')
  api.defaults.adapter = originalAdapter
})

// StrictMode runs effects twice, as in development
const show = (hash = '') => act(async () => {
  window.history.replaceState(null, '', `/login${hash}`)
  root.render(<StrictMode><ToastContainer /><MemoryRouter initialEntries={['/login']}><Routes>
    <Route path="/login" element={<Login />} /><Route path="/" element={<>home</>} />
  </Routes></MemoryRouter></StrictMode>)
})
const session = { token: 'abc', user: { id: '1', username: 'alix', role: 'viewer' } }

const fill = (input: Element, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
})
const submit = async () => {
  const [name, password] = host.querySelectorAll('input')
  await fill(name, 'alix')
  await fill(password, 'secret')
  await act(async () => (host.querySelector('button[type=submit]') as HTMLElement).click())
}

it('shows the SSO button before anyone is logged in', async () => {
  replies['get /auth/oidc/status'] = [200, { enabled: true, button_label: 'Entrer' }]
  await show()
  const link = host.querySelector('a')!
  expect(link.textContent).toContain('Entrer')
  expect(link.getAttribute('href')).toBe('/api/auth/oidc/authorize')
})

it('hides the SSO button when it is off', async () => {
  await show()
  expect(host.querySelector('a')).toBeNull()
})

it('opens the session once, back from the provider', async () => {
  replies['post /auth/oidc/session'] = [200, session]
  await show('#sso=ok')
  expect(useAuthStore.getState().token).toBe('abc')
  expect(host.textContent).toBe('home')
  expect(calls.filter(c => c.startsWith('post'))).toHaveLength(1)
  expect(window.location.hash).toBe('')
})

it('ignores a token placed in the address', async () => {
  await show('#oidc_token=volé')
  expect(useAuthStore.getState().token).toBeNull()
})

it('explains why SSO was refused', async () => {
  await show('#sso_error=not_allowed')
  expect(host.textContent).toContain("n'est pas autorisée")
  expect(calls.some(c => c.startsWith('post'))).toBe(false)
})

it('says when the session could not be opened', async () => {
  replies['post /auth/oidc/session'] = [401, { error: 'Connexion SSO expirée, recommencez' }]
  await show('#sso=ok')
  expect(host.textContent).toContain('Connexion SSO expirée')
})

it.each([
  [429, 'Trop de tentatives. Réessayez dans 15 min.'],
  [401, 'Identifiants invalides'],
])('shows the reason given by the server (%i)', async (status, error) => {
  replies['post /auth/login'] = [status, { error }]
  await show()
  await submit()
  expect(host.textContent).toContain(error)
})
