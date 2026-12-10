import { act } from 'react'
import { AxiosError } from 'axios'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import api from '../api/client'
import { ToastContainer } from '../components/ui/ToastContainer'
import { useAppStore } from '../store/appStore'
import CreateVmWizard from './CreateVmWizard'
import Provision from './Provision'
import RestoreWizard from './RestoreWizard'
import RollingUpdate from './RollingUpdate'

// Restoring, creating or updating VMs must never claim a success that did not happen.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const UPID = 'UPID:n1:1:2:3:qmrestore:100:root@pam:'
const BACKUP = {
  volid: 'nas:backup/a.zst', vmid: 100, vm_name: 'db', vm_type: 'qemu', node: 'n1', shared: true,
  created_at: '2026-01-01T00:00:00Z', size_bytes: 1e9,
}
const VMS = [100, 101].map(vmid => ({ vmid, name: `vm${vmid}`, type: 'qemu', status: 'stopped', node: 'n1' }))
const RESOURCES = {
  isos: [{ volid: 'nas:iso/x.iso', name: 'x.iso', size: 1, storage: 'nas' }], templates: [],
  storages: [{ storage: 'nas', type: 'nfs' }], bridges: [{ iface: 'vmbr0', active: true }],
}
const refuse = (status: number, error: string) => ({ refuse: { status, data: { error } } })
const DOWN = { down: true }

let root: Root
let host: HTMLElement
let replies: Record<string, unknown>
let posted: { url: string; data: any }[]
const originalAdapter = api.defaults.adapter

beforeEach(() => {
  vi.useFakeTimers()
  useAppStore.setState({ clusters: [{ id: 'c1', name: 'Prod', host: 'h', status: 'connected' }], selectedCluster: null, toasts: [] })
  posted = []
  replies = {
    '/restore/backups': { backups: [BACKUP], errors: [] },
    '/restore/targets': {
      nodes: [{ node: 'n1', storages: [{ storage: 'nas', content: 'images' }, { storage: 'iso', content: 'iso' }] }],
      vms: VMS,
    },
    '/restore/execute': { upid: UPID },
    '/provision': { upid: UPID },
    '/provision-resources': RESOURCES,
    '/qemu': { upid: UPID },
    '/status': { status: { status: 'running' } },
    '/vms': { vms: VMS },
  }
  api.defaults.adapter = async config => {
    const url = config.url ?? ''
    if (config.method === 'post') posted.push({ url, data: JSON.parse(config.data ?? '{}') })
    const key = Object.keys(replies).filter(k => url.endsWith(k)).sort((a, b) => b.length - a.length)[0]
    const reply = key ? replies[key] as any : null
    if (reply?.down) throw new AxiosError('down')
    const response = { status: 200, statusText: '', headers: {}, config, data: reply }
    if (reply?.refuse) throw new AxiosError('refused', '', config, null, { ...response, ...reply.refuse })
    return response
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  api.defaults.adapter = originalAdapter
  vi.useRealTimers()
})

const wait = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const open = async (page: React.ReactNode, state?: unknown) => {
  await act(async () => root.render(<MemoryRouter initialEntries={[{ pathname: '/', state }]}>{page}<ToastContainer /></MemoryRouter>))
  await wait()
}
const text = () => host.textContent ?? ''
const button = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent?.includes(label))!
const click = async (label: string) => { await act(async () => button(label).click()); await wait() }
const field = (label: string) =>
  [...host.querySelectorAll('label')].find(l => l.textContent?.includes(label))!.querySelector('input, select') as HTMLInputElement
const type = (el: HTMLElement, value: string) => act(async () => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
})
const taskEnds = async (exitstatus: string) => {
  replies['/status'] = { status: { status: 'stopped', exitstatus } }
  await wait(2000)
}

// ── Restore ─────────────────────────────────────────────────────────────────

const prepareRestore = async (vmid = '555') => {
  await open(<RestoreWizard />)
  await click('db')
  await type(field('VMID cible'), vmid)
  await type(field('Stockage cible'), 'nas')
}

it('follows a restore to its end', async () => {
  await prepareRestore()
  await click('Lancer la restauration')
  expect(posted[0].data).toEqual({
    cluster_id: 'c1', volid: BACKUP.volid, vmid: 555, node: 'n1', storage: 'nas', start: false, overwrite: false,
  })
  await wait(10_000)
  expect(text()).toContain('est en cours')
  expect(text()).not.toContain('est terminée')
  await taskEnds('OK')
  expect(text()).toContain('La restauration est terminée')
})

it('shows why a restore failed', async () => {
  await prepareRestore()
  await click('Lancer la restauration')
  await taskEnds('no space left on device')
  expect(text()).toContain('La restauration a échoué')
  expect(text()).toContain('no space left on device')
})

it('shows why a restore was refused', async () => {
  replies['/restore/execute'] = refuse(502, 'VM is locked')
  await prepareRestore()
  await click('Lancer la restauration')
  expect(text()).toContain('a échoué')
  expect(text()).toContain('VM is locked')
})

it.each(['start', 'follow-up'])('claims nothing when the server goes silent (%s)', async when => {
  if (when === 'start') replies['/restore/execute'] = DOWN
  else replies['/status'] = DOWN
  await prepareRestore()
  await click('Lancer la restauration')
  await wait(10_000)
  expect(text()).toContain('résultat inconnu')
  expect(text()).toContain('Vérifiez dans Proxmox')
})

it('survives a short outage during a restore', async () => {
  await prepareRestore()
  await click('Lancer la restauration')
  replies['/status'] = DOWN
  await wait(6000)
  await taskEnds('OK')
  expect(text()).toContain('est terminée')
})

it('never overwrites a VM without a clear agreement', async () => {
  await prepareRestore('100')
  expect(button('Lancer la restauration').disabled).toBe(true)
  await act(async () => field('Écraser définitivement').click())
  await click('Lancer la restauration')
  expect(posted[0].data.overwrite).toBe(true)
})

it('forgets the agreement when the target changes', async () => {
  await prepareRestore('100')
  await act(async () => field('Écraser définitivement').click())
  await type(field('VMID cible'), '101')
  expect(button('Lancer la restauration').disabled).toBe(true)
})

it('refuses to overwrite a running VM', async () => {
  replies['/restore/targets'] = { ...replies['/restore/targets'] as object, vms: [{ ...VMS[0], status: 'running' }] }
  await prepareRestore('100')
  expect(text()).toContain('est allumée')
  expect(button('Lancer la restauration').disabled).toBe(true)
})

it('only offers storages that can hold the VM', async () => {
  await prepareRestore()
  expect([...field('Stockage cible').querySelectorAll('option')].map(o => o.textContent)).toEqual(['Choisir…', 'nas'])
})

it('opens on the backup chosen elsewhere', async () => {
  await open(<RestoreWizard />, { clusterId: 'c1', volid: BACKUP.volid })
  expect(button('Lancer la restauration')).toBeTruthy()
})

it('invents no backup', async () => {
  replies['/restore/backups'] = refuse(404, 'Cluster non connecté')
  await open(<RestoreWizard />)
  expect(text()).toContain('Cluster non connecté')
  expect(text()).not.toContain('Aucune sauvegarde')
})

// ── Creation ────────────────────────────────────────────────────────────────

const create = async () => {
  await open(<Provision />)
  await type(host.querySelector('input')!, 'n1')
  await click('Suivant')
  await click('x.iso')
  await click('Suivant')
  await type(host.querySelector('input[placeholder="ma-vm"]')!, 'neuve')
  await click('Suivant')
  await click('Créer la VM')
}

it('announces a created VM only once it exists', async () => {
  await create()
  expect(text()).toContain('La création est en cours')
  await taskEnds('OK')
  expect(text()).toContain('La création est terminée')
})

it.each([refuse(500, 'disque plein'), refuse(404, 'disque plein')])('shows why a VM was not created', async reply => {
  replies['/qemu'] = reply
  await create()
  expect(text()).toContain('La création a échoué')
  expect(text()).toContain('disque plein')
  await click('Modifier et réessayer')
  expect(button('Créer la VM')).toBeTruthy()
})

it.each([['Provision', Provision], ['CreateVmWizard', CreateVmWizard]])('%s invents no ISO', async (_, Page) => {
  replies['/provision-resources'] = refuse(500, 'nœud éteint')
  await open(<Page />)
  await type(host.querySelector('input')!, 'n1')
  await click('Suivant')
  expect(text()).toContain('nœud éteint')
  expect(button('Suivant').disabled).toBe(true)
})

it.each([['OK', 'La création est terminée'], ['boom', 'La création a échoué']])('the wizard waits for the task (%s)', async (exit, expected) => {
  replies['/provision/vm'] = { upid: UPID }
  await open(<CreateVmWizard />)
  await type(host.querySelector('input')!, 'n1')
  await click('Suivant')
  await click('x.iso')
  await click('Suivant')
  await type(host.querySelector('input[placeholder="my-vm"]')!, 'neuve')
  await click('Suivant')
  await click('Suivant')
  await click('Créer')
  expect(text()).toContain('est en cours')
  await taskEnds(exit)
  expect(text()).toContain(expected)
})

// ── Rolling update ──────────────────────────────────────────────────────────

const SESSION = {
  id: 's1', cluster_id: 'c1', status: 'running', action: 'reboot', started_at: '', ended_at: null,
  vms: [{ vmid: 100, node: 'n1', name: 'vm100', status: 'processing', message: '' }],
}

it('starts on the real VMs, after confirmation', async () => {
  replies['/rolling-update'] = null
  await open(<RollingUpdate />)
  expect(button('Démarrer').disabled).toBe(true)
  await act(async () => field('vm100').click())
  await click('Démarrer')
  expect(posted).toEqual([])
  replies['/rolling-update'] = SESSION
  await click('Confirmer')
  expect(posted[0].data).toMatchObject({ vm_list: [{ vmid: 100 }], action: 'reboot' })
  replies['/status'] = { ...SESSION, status: 'failed', vms: [{ ...SESSION.vms[0], status: 'error', message: 'verrouillée' }] }
  await wait(2000)
  expect(text()).toContain('Arrêté sur une erreur')
  expect(text()).toContain('verrouillée')
})

it('simulates nothing when the start is refused', async () => {
  await open(<RollingUpdate />)
  await act(async () => field('vm100').click())
  replies['/rolling-update'] = refuse(409, 'déjà en cours')
  await click('Démarrer')
  await click('Confirmer')
  expect(text()).toContain('Lancement impossible : déjà en cours')
  expect(text()).not.toContain('Nouvelle session')
})

it('finds the running session again, and says when it loses track', async () => {
  replies['/rolling-update'] = SESSION
  await open(<RollingUpdate />)
  expect(text()).toContain('En cours')
  replies['/status'] = DOWN
  await wait(2000)
  expect(text()).toContain("n'est peut-être plus à jour")
})

it('invents no VM', async () => {
  replies['/vms'] = DOWN
  await open(<RollingUpdate />)
  expect(text()).toContain('Impossible de lire les VM')
  expect(button('Démarrer').disabled).toBe(true)
})
