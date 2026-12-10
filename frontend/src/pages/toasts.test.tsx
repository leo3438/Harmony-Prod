import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '../api/client'
import BackupVerify from './BackupVerify'
import { ToastContainer } from '../components/ui/ToastContainer'
import { useAppStore } from '../store/appStore'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const BACKUP = {
  id: '1', volid: 'local:backup/1', vm_name: 'db', vmid: 101, status: 'ok', size_bytes: 1e9,
  checksum_ok: true, restore_test: 'passed', verified_at: '2026-01-01T00:00:00Z',
  duration_s: 1, message: '',
}

let root: Root
let host: HTMLElement
const originalAdapter = api.defaults.adapter

beforeEach(async () => {
  useAppStore.setState({ toasts: [] })
  api.defaults.adapter = async config => {
    const data = config.url === '/backup-verify/results' ? [BACKUP] : config.method === 'get' ? [] : {}
    return { status: 200, statusText: '', data, headers: {}, config }
  }
  host = document.createElement('div')
  root = createRoot(host)
  await act(async () => root.render(<MemoryRouter><BackupVerify /><ToastContainer /></MemoryRouter>))
})
afterEach(() => {
  act(() => root.unmount())
  api.defaults.adapter = originalAdapter
})

// Passing an object to addToast used to blank the whole app
it('survives a notification and displays its text', async () => {
  await act(async () => useAppStore.getState().addToast('Bonjour', 'success'))
  expect(host.textContent).toContain('Bonjour')
})

it('shows the page subtitle', () => {
  expect(host.textContent).toContain('Intégrité et test de restauration des backups')
})

it('notifies when a check is started', async () => {
  const button = [...host.querySelectorAll('button')].find(b => /vérifier/i.test(b.textContent ?? ''))
  expect(button).toBeDefined()
  await act(async () => button!.click())
  expect(useAppStore.getState().toasts.every(t => typeof t.message === 'string')).toBe(true)
  expect(host.textContent).toContain('Vérification lancée')
})
