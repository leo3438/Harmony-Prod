import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '../api/client'
import { useAppStore } from '../store/appStore'
import { SchedulePanel } from '../components/schedules/SchedulePanel'
import ChangeFreeze from './access/ChangeFreeze'
import Scheduler from './nodes/Scheduler'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: Root
let host: HTMLElement
let replies: Record<string, unknown>
let sent: Record<string, any>
const originalAdapter = api.defaults.adapter

beforeEach(() => {
  useAppStore.setState({ clusters: [{ id: 'c1', name: 'Mon cluster', host: 'h', status: 'connected' }], toasts: [] })
  sent = {}
  replies = {}
  api.defaults.adapter = async config => {
    const key = `${config.method} ${config.url}`
    if (config.data) sent[key] = JSON.parse(config.data)
    return { status: 200, statusText: '', data: replies[key] ?? null, headers: {}, config }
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

const show = (Page: React.ComponentType) => act(async () => root.render(<MemoryRouter><Page /></MemoryRouter>))
const button = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === label)!
const click = (label: string) => act(async () => button(label).click())
const field = (label: string) => [...host.querySelectorAll('label')].find(l => l.textContent?.startsWith(label))!
  .parentElement!.querySelector('select, input') as HTMLInputElement
const fill = (label: string, value: string) => act(async () => {
  const el = field(label)
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
})

const SCHEDULE = { id: 's1', name: 'ma-nuit', cluster_id: 'c1', vmid: 101, node: 'n2', vm_type: 'lxc', action: 'backup',
  storage: 'nas', hour: 2, minute: 0, days: [1], enabled: true }

it('plans a backup on a real VM and storage', async () => {
  replies['get /schedules'] = { schedules: [] }
  replies['get /clusters/c1/vms'] = { vms: [
    { vmid: 100, name: 'a', type: 'qemu', node: 'n1' }, { vmid: 101, name: 'b', type: 'lxc', node: 'n2' }] }
  replies['get /clusters/c1/nodes/n1/backup-storages'] = { storages: [] }
  replies['get /clusters/c1/nodes/n2/backup-storages'] = { storages: [{ storage: 'nas' }] }
  replies['post /schedules'] = { schedule: SCHEDULE }
  await show(Scheduler)
  await click('Nouvelle tâche')
  await fill('Nom', 'ma-nuit')
  expect(host.textContent).toContain('Aucun stockage de sauvegarde disponible sur n1')
  expect(button('Créer la tâche').disabled).toBe(true)
  await fill('VM', '101')
  await click('Créer la tâche')
  expect(sent['post /schedules']).toMatchObject({ vmid: 101, node: 'n2', vm_type: 'lxc', action: 'backup', storage: 'nas' })
})

it('plans and lists the tasks of one VM', async () => {
  replies['get /schedules'] = { schedules: [
    { ...SCHEDULE, id: 'a', name: 'la-mienne' },
    { ...SCHEDULE, id: 'b', name: 'autre-vm', vmid: 100 },
    { ...SCHEDULE, id: 'c', name: 'autre-cluster', cluster_id: 'c2' }] }
  replies['get /clusters/c1/vms'] = { vms: [
    { vmid: 100, name: 'a', type: 'qemu', node: 'n1' }, { vmid: 101, name: 'b', type: 'lxc', node: 'n2' }] }
  replies['post /schedules'] = { schedule: { ...SCHEDULE, id: 'd', name: 'nouvelle' } }
  await show(() => <SchedulePanel target={{ clusterId: 'c1', vmid: 101 }} />)
  expect(host.textContent).toContain('la-mienne')
  expect(host.textContent).not.toContain('autre-')
  await click('Nouvelle tâche')
  await fill('Nom', 'nouvelle')
  await fill('Action', 'stop')
  await click('Créer la tâche')
  expect(sent['post /schedules']).toMatchObject({ cluster_id: 'c1', vmid: 101, node: 'n2', vm_type: 'lxc', action: 'stop' })
  expect(host.textContent).toContain('nouvelle')
})

it('shows why the last run failed', async () => {
  replies['get /schedules'] = { schedules: [{ ...SCHEDULE, last_error: 'disque plein' }] }
  await show(Scheduler)
  expect(host.textContent).toContain('Dernier échec : disque plein')
})

it('sends and shows freezes in the right time zone', async () => {
  // Whatever the zone of the test machine
  const utc = (local: string) => new Date(local).toISOString().slice(0, 16)
  replies['get /change-freeze'] = [{ id: 'f', title: 'Noël', start_dt: utc('2026-12-24T18:00'), end_dt: utc('2026-12-26T08:00'), reason: '', severity: 'hard' }]
  await show(ChangeFreeze)
  expect(host.textContent).toContain('24/12/2026 18:00')
  await click('Nouveau gel')
  await fill('Titre', 'x')
  await fill('Début', '2026-07-01T12:00')
  await fill('Fin', '2026-07-01T14:00')
  await click('Créer')
  expect(sent['post /change-freeze']).toMatchObject({ start_dt: utc('2026-07-01T12:00'), end_dt: utc('2026-07-01T14:00') })
})

it('limits the snapshots a task keeps', async () => {
  replies['get /schedules'] = { schedules: [] }
  replies['get /clusters/c1/vms'] = { vms: [{ vmid: 100, name: 'a', type: 'qemu', node: 'n1' }] }
  replies['post /schedules'] = { schedule: { ...SCHEDULE, action: 'snapshot', keep_last: 3 } }
  await show(Scheduler)
  await click('Nouvelle tâche')
  await fill('Nom', 'snaps')
  await fill('Action', 'snapshot')
  expect(field('Snapshots gardés').value).toBe('7')
  await fill('Snapshots gardés', '0')
  expect(button('Créer la tâche').disabled).toBe(true)
  await fill('Snapshots gardés', '3')
  await click('Créer la tâche')
  expect(sent['post /schedules']).toMatchObject({ action: 'snapshot', keep_last: 3 })
})

it('tells what Proxmox made of the last run', async () => {
  replies['get /schedules'] = { schedules: [
    { ...SCHEDULE, id: 'a', last_status: 'running' },
    { ...SCHEDULE, id: 'b', last_status: 'unknown', last_error: 'Harmony a redémarré' },
    { ...SCHEDULE, id: 'c', action: 'snapshot', keep_last: null }] }
  await show(Scheduler)
  expect(host.textContent).toContain('En cours sur Proxmox')
  expect(host.textContent).toContain('Résultat inconnu : Harmony a redémarré')
  expect(host.textContent).not.toContain('Dernier échec')
})
