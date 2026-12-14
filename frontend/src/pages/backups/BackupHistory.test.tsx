import { act } from 'react'
import { AxiosError } from 'axios'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '../../api/client'
import { useAppStore } from '../../store/appStore'
import { BackupDrawer } from '../../components/vm/BackupDrawer'
import BackupHistory from './BackupHistory'
import type { Vm } from '../../api/types'

// A storage that cannot be read must not look like a storage without backups.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: Root
let host: HTMLElement
let replies: Record<string, unknown>
const originalAdapter = api.defaults.adapter
const BACKUP = { volid: 'nas:backup/a.zst', vmid: 100, ctime: 1, size: 1e9, storage: 'nas', format: 'vma.zst', node: 'n1' }

beforeEach(() => {
  useAppStore.setState({ clusters: [{ id: 'c1', name: 'Prod', host: 'h', status: 'connected' }], toasts: [] })
  replies = { 'get /clusters/c1/nodes': { data: [{ node: 'n1', status: 'online' }] } }
  api.defaults.adapter = async config => {
    const reply = replies[`${config.method} ${config.url}`]
    if (reply instanceof Error) throw reply
    return { status: 200, statusText: '', data: reply ?? null, headers: {}, config }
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

const show = (page: React.ReactNode) => act(async () => root.render(<MemoryRouter>{page}</MemoryRouter>))
const text = () => document.body.textContent ?? ''
const refused = (error: string) => new AxiosError('x', '502', undefined, undefined,
  { status: 502, data: { error }, statusText: '', headers: {}, config: {} as never })

it('names the storages it could not read', async () => {
  replies['get /clusters/c1/nodes/n1/backup-history'] = { backups: [BACKUP], errors: ['pbs : hors ligne'] }
  await show(<BackupHistory />)
  expect(text()).toContain('Liste incomplète')
  expect(text()).toContain('pbs : hors ligne')
  expect(text()).toContain('nas')
})

it('does not say there is no backup when nothing could be read', async () => {
  replies['get /clusters/c1/nodes/n1/backup-history'] = refused('Aucun stockage lisible : nas : hors ligne')
  await show(<BackupHistory />)
  expect(text()).toContain('Lecture impossible : Aucun stockage lisible')
  expect(text()).not.toContain('Aucun backup trouvé')
})

const VM = { vmid: 100, name: 'db', type: 'qemu', node: 'n1', cluster_id: 'c1', status: 'running' } as Vm

it('warns in the backups of a VM', async () => {
  replies['get /clusters/c1/nodes/n1/backup-storages'] = { storages: [{ storage: 'nas', type: 'nfs', active: 1 }] }
  replies['get /clusters/c1/vms/qemu/100/backups'] = { backups: [], errors: ['pbs : hors ligne'] }
  await show(<BackupDrawer vm={VM} onClose={() => {}} />)
  expect(text()).toContain('pbs : hors ligne')
  expect(text()).toContain('Aucun backup dans les stockages lus')
})

it('shows why the backups of a VM were not read', async () => {
  replies['get /clusters/c1/nodes/n1/backup-storages'] = { storages: [] }
  replies['get /clusters/c1/vms/qemu/100/backups'] = refused('nœud injoignable')
  await show(<BackupDrawer vm={VM} onClose={() => {}} />)
  expect(text()).toContain('Lecture impossible : nœud injoignable')
  expect(text()).not.toContain('Aucun backup')
})
