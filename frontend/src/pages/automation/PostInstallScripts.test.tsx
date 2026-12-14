import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '../../api/client'
import { useAppStore } from '../../store/appStore'
import PostInstallScripts from './PostInstallScripts'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: Root
let host: HTMLElement
let replies: Record<string, unknown>
const originalAdapter = api.defaults.adapter

beforeEach(() => {
  useAppStore.setState({ clusters: [{ id: 'c1', name: 'Prod', host: 'h', status: 'connected' }], toasts: [] })
  replies = {
    '/postinstall/scripts': { scripts: [] },
    '/postinstall/jobs': { jobs: [
      { id: 'j1', cluster_id: 'c1', vmid: 100, script_name: 'maj-systeme', method: 'ssh', status: 'error', started_at: '2026-12-01T10:00:00' },
      { id: 'j2', cluster_id: 'c1', vmid: 101, script_name: 'docker', method: 'ssh', status: 'unknown', started_at: '2026-12-02T10:00:00' }] },
    '/postinstall/jobs/j1': { id: 'j1', output: 'apt: verrou occupé', error: 'code 100' },
  }
  api.defaults.adapter = async config => (
    { status: 200, statusText: '', data: replies[config.url ?? ''] ?? null, headers: {}, config })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  api.defaults.adapter = originalAdapter
})

it('lists the runs of every VM and opens one on its output', async () => {
  await act(async () => root.render(<MemoryRouter><PostInstallScripts /></MemoryRouter>))
  expect(host.textContent).toContain('maj-systeme')
  expect(host.textContent).toContain('Prod · VM 100')
  expect(host.textContent).toContain('échec')
  expect(host.textContent).toContain('inconnu')
  expect(host.textContent).not.toContain('apt: verrou occupé')
  const row = [...host.querySelectorAll('button')].find(b => b.textContent?.includes('maj-systeme'))!
  await act(async () => row.click())
  expect(host.textContent).toContain('apt: verrou occupé')
  expect(host.textContent).toContain('code 100')
})
