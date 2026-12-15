import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '../../api/client'
import { useAppStore } from '../../store/appStore'
import { useAuthStore } from '../../store/authStore'
import VmDetail from './VmDetail'

// Passer d'une machine à une autre ne garde rien de la première (5.11).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: Root
let host: HTMLElement
let asked: string[]
let go: (to: string) => void
const originalAdapter = api.defaults.adapter

beforeEach(() => {
  asked = []
  useAppStore.setState({ clusters: [{ id: 'c1', name: 'prod', host: 'h', status: 'connected' }] as never, toasts: [] })
  useAuthStore.setState({ user: { username: 'u', role: 'admin' } as never })
  api.defaults.adapter = async config => {
    const url = config.url ?? ''
    asked.push(url)
    const vmid = Number(url.match(/\/(\d+)\//)?.[1])
    const data = url.endsWith('/status') ? { vmid, name: `vm-${vmid}`, status: 'running', node: 'pve1', type: 'qemu' }
      : url.endsWith('/detect') ? { is_pfsense: vmid === 101, detected_by: 'nom' }
      : url.endsWith('/notes') ? [{ id: `n${vmid}`, text: `note de ${vmid}`, author: 'u', created_at: '2026-12-15' }]
      : url.includes('/config') ? {} : []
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

function Driver() {
  go = useNavigate()
  return null
}

const show = () => act(async () => root.render(
  <MemoryRouter initialEntries={['/vms/c1/qemu/101?node=pve1']}>
    <Driver />
    <Routes><Route path="/vms/:clusterId/:vmType/:vmid" element={<VmDetail />} /></Routes>
  </MemoryRouter>))
const button = (text: string) => [...host.querySelectorAll('button')].find(b => b.textContent === text)
const tabs = () => [...host.querySelectorAll('[role=tab]')].map(t => t.textContent)

it('the open tab follows when another machine is shown', async () => {
  await show()
  await act(async () => button('Plus')!.click())
  await act(async () => button('Notes')!.click())
  expect(asked).toContain('/clusters/c1/vms/101/notes')
  await act(async () => go('/vms/c1/qemu/102?node=pve1'))
  expect(asked).toContain('/clusters/c1/vms/102/notes')
})

it('the pfSense tab does not stay on the next machine', async () => {
  await show()
  await act(async () => button('Plus')!.click())
  expect(button('pfSense')).toBeDefined()
  await act(async () => go('/vms/c1/qemu/102?node=pve1'))
  await act(async () => button('Plus')!.click())
  expect(button('pfSense')).toBeUndefined()
  expect(tabs()).not.toContain('pfSense')
})
