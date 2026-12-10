import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it } from 'vitest'
import api from '../api/client'
import ApiDocs from './ApiDocs'
import OidcSettings from './OidcSettings'
import Prometheus from './Prometheus'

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
  const host = await show(<Prometheus />)
  expect(host.innerHTML).toContain(`${window.location.origin}/metrics`)
  expect(host.textContent).toContain(`targets: ['${window.location.host}']`)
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
