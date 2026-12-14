import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '../../api/client'
import BackupVerify from './BackupVerify'
import { ToastContainer } from '../../components/ui/ToastContainer'
import { useAppStore } from '../../store/appStore'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const BACKUP = {
  cluster_id: 'c1', cluster_name: 'Mon cluster', node: 'n1', volid: 'nas:backup/a.zst', vmid: 101,
  vm_name: 'db', size_bytes: 1e9, created_at: '2026-01-01T00:00:00Z', status: 'unverified',
  message: '', verified_at: null, duration_s: null, verifiable: true,
}

let root: Root
let host: HTMLElement
let posted: unknown[]
const originalAdapter = api.defaults.adapter

async function open(backups: unknown[] | null, errors: unknown[] = []) {
  useAppStore.setState({ toasts: [] })
  posted = []
  api.defaults.adapter = async config => {
    if (config.method === 'post') posted.push(JSON.parse(config.data))
    if (config.url === '/backup-verify/results' && !backups) throw new Error('down')
    const data = config.url === '/backup-verify/results' ? { backups, errors } : {}
    return { status: 200, statusText: '', data, headers: {}, config }
  }
  host = document.createElement('div')
  root = createRoot(host)
  await act(async () => root.render(<MemoryRouter><BackupVerify /><ToastContainer /></MemoryRouter>))
}
const buttons = () => [...host.querySelectorAll('button')].filter(b => /vérifier/i.test(b.textContent ?? ''))

beforeEach(() => open([BACKUP]))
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
  expect(host.textContent).toContain('Intégrité des archives de sauvegarde')
})

it('notifies when a check is started', async () => {
  await act(async () => buttons()[0].click())
  expect(posted).toEqual([{ cluster_id: 'c1', volid: 'nas:backup/a.zst' }])
  expect(host.textContent).toContain('Vérification lancée pour 1 sauvegarde')
})

it('never shows an unchecked backup as sound', () => {
  expect(host.textContent).toContain('dbvmid 101Non vérifiée')
})

it('invents no backup', async () => {
  act(() => root.unmount())
  await open([])
  expect(host.textContent).toContain('Aucune sauvegarde trouvée')
  act(() => root.unmount())
  await open(null)
  expect(host.textContent).toContain('Impossible de lire les sauvegardes')
  expect(host.textContent).not.toContain('Aucune sauvegarde trouvée')
})

it('says when the list is incomplete', async () => {
  act(() => root.unmount())
  await open([], [{ cluster: 'Prod', message: 'Cluster non connecté' }])
  expect(host.textContent).toContain('Prod : Cluster non connecté')
})

it('offers no check on an archive it cannot check', async () => {
  act(() => root.unmount())
  await open([{ ...BACKUP, verifiable: false, message: 'Archive non compressée' }])
  expect(buttons()).toHaveLength(1)
  expect(buttons()[0].disabled).toBe(true)
})
