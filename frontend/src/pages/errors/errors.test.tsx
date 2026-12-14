import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ErrorBoundary } from '../../components/layout/ErrorBoundary'
import Crashed from '../../components/errors/Crashed'
import NotFound from './NotFound'
import Forbidden from './Forbidden'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: Root
let host: HTMLElement
beforeEach(() => { host = document.createElement('div'); root = createRoot(host) })
afterEach(() => { act(() => root.unmount()); vi.restoreAllMocks() })

const show = (path: string, element: React.ReactNode) => act(() => root.render(
  <MemoryRouter initialEntries={[path]}><Routes><Route path="*" element={element} /></Routes></MemoryRouter>))

it('names the unknown address and offers a way back', () => {
  show('/vieille-page', <NotFound />)
  expect(host.querySelector('h1')?.textContent).toBe('Page introuvable')
  expect(host.textContent).toContain('/vieille-page')
  expect([...host.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual(['/', '/pages'])
})

it('explains a page kept for admins instead of leaving silently', () => {
  show('/users', <Forbidden />)
  expect(host.querySelector('h1')?.textContent).toBe('Accès réservé')
  expect(host.textContent).toContain('administrateur')
})

it('shows the error of a page that crashes, not a blank screen', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const Broken = () => { throw new Error('vms.map is not a function') }
  show('/vms', <ErrorBoundary fallback={error => <Crashed error={error} />}><Broken /></ErrorBoundary>)
  expect(host.querySelector('h1')?.textContent).toBe('Cette page a rencontré une erreur')
  expect(host.textContent).toContain('vms.map is not a function')
  expect(host.textContent).toContain('Recharger la page')
})
