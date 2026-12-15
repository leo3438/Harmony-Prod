import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '../../api/client'
import { useAppStore } from '../../store/appStore'
import CrossMigration from './CrossMigration'

// The two views are picked with the same selector as the other pages.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: Root
let host: HTMLElement
const originalAdapter = api.defaults.adapter

beforeEach(() => {
  useAppStore.setState({ clusters: [], toasts: [] })
  api.defaults.adapter = async config => ({ status: 200, statusText: '', data: { jobs: [] }, headers: {}, config })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  api.defaults.adapter = originalAdapter
})

const button = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent === label)!

it('switches between the migrations and a new one', async () => {
  await act(async () => root.render(<MemoryRouter><CrossMigration /></MemoryRouter>))
  expect(host.querySelector('[role=group][aria-label=Vue]')).not.toBeNull()
  expect(button('Migrations 0').getAttribute('aria-pressed')).toBe('true')
  expect(host.textContent).toContain('Aucune migration lancée')
  await act(async () => button('Nouvelle migration').click())
  expect(button('Nouvelle migration').getAttribute('aria-pressed')).toBe('true')
  expect(host.textContent).toContain('Source')
  expect(host.textContent).not.toMatch(/\bJobs?\b/)
})
