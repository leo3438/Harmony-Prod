import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { AuthGuard } from './AuthGuard'
import { useAuthStore } from '../../store/authStore'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const user = { id: '1', username: 'admin', role: 'admin' } as never
let root: Root
let host: HTMLElement

const render = () => act(() => root.render(
  <MemoryRouter initialEntries={['/vms']}>
    <Routes>
      <Route path="/login" element={<>login page</>} />
      <Route path="/portal" element={<AuthGuard><>portal</></AuthGuard>} />
      <Route path="/vms" element={<AuthGuard><>private page</></AuthGuard>} />
    </Routes>
  </MemoryRouter>,
))

beforeEach(() => {
  useAuthStore.getState().clearAuth()
  host = document.createElement('div')
  root = createRoot(host)
})
afterEach(() => act(() => root.unmount()))

it('redirects to login by default when logged out', () => {
  render()
  expect(host.textContent).toBe('login page')
})

it('shows the page when logged in', () => {
  useAuthStore.getState().setAuth('abc', user)
  render()
  expect(host.textContent).toBe('private page')
})

it('redirects as soon as the session ends', () => {
  useAuthStore.getState().setAuth('abc', user)
  render()
  act(() => useAuthStore.getState().clearAuth())
  expect(host.textContent).toBe('login page')
})

it('keeps a client out of the admin interface', () => {
  useAuthStore.getState().setAuth('abc', { ...(user as object), role: 'client' } as never)
  render()
  expect(host.textContent).toBe('portal')
})
