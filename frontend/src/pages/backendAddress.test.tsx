import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it } from 'vitest'
import api from '../api/client'
import Audit from './access/Audit'
import ApiDocs from './clients/ApiDocs'
import OidcSettings from './access/OidcSettings'
import Prometheus from './automation/Prometheus'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: Root
const originalAdapter = api.defaults.adapter

async function show(page: React.ReactNode, data: unknown = []) {
  api.defaults.adapter = async config => ({ status: 200, statusText: '', data, headers: {}, config })
  const host = document.createElement('div')
  root = createRoot(host)
  await act(async () => root.render(<MemoryRouter>{page}</MemoryRouter>))
  return host
}
afterEach(() => {
  act(() => root.unmount())
  api.defaults.adapter = originalAdapter
})

it('Prometheus shows the real metrics address and target', async () => {
  const host = await show(<Prometheus />, 'harmony_test_metric 1')
  expect(host.innerHTML).toContain(`${window.location.origin}/metrics`)
  expect(host.textContent).toContain(`targets: ['${window.location.host}']`)
  expect(host.textContent).toContain('credentials:')
  // Read through the API client, which sends the session
  await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Charger les métriques'))!.click())
  expect(host.querySelector('pre:last-of-type')).not.toBeNull()
  expect(host.textContent).toContain('harmony_test_metric')
})

it('the audit log says who did what, in local time', async () => {
  const host = await show(<Audit />, { entries: [{
    id: 1, ts: '2026-07-01 10:00:00', method: 'POST', path: '/api/x', status: 200, duration_ms: 1,
    ip: '10.0.0.1', username: 'alix', user_agent: '', body_summary: '',
  }] })
  expect(host.textContent).toContain('alix')
  const local = new Date('2026-07-01T10:00:00Z')
  expect(host.textContent).toContain(`${String(local.getHours()).padStart(2, '0')}:00:00`)
})

it('API docs show the real address', async () => {
  const host = await show(<ApiDocs />)
  expect(host.textContent).toContain(`${window.location.origin}/api/clusters`)
})

it('SSO replaces the old callback saved in the database', async () => {
  const host = await show(<OidcSettings />, {
    enabled: 0, provider_name: 'custom', client_id: '', client_secret: '', discovery_url: '',
    redirect_uri: 'http://localhost:5000/api/auth/oidc/callback', button_label: 'SSO',
  })
  const values = [...host.querySelectorAll('input')].map(i => i.value)
  expect(values).toContain(`${window.location.origin}/api/auth/oidc/callback`)
})
