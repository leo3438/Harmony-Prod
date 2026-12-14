import { act } from 'react'
import { AxiosError } from 'axios'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import api from '../api/client'
import { ToastContainer } from '../components/ui/ToastContainer'
import { useAppStore } from '../store/appStore'
import CreateVmWizard from './machines/CreateVmWizard'
import RestoreWizard from './backups/RestoreWizard'
import RollingUpdate from './nodes/RollingUpdate'

// Restoring, creating or updating VMs must never claim a success that did not happen.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const UPID = 'UPID:n1:1:2:3:qmrestore:100:root@pam:'
const BACKUP = {
  volid: 'nas:backup/a.zst', vmid: 100, vm_name: 'db', vm_type: 'qemu', node: 'n1', shared: true,
  created_at: '2026-01-01T00:00:00Z', size_bytes: 1e9,
}
const VMS = [100, 101].map(vmid => ({ vmid, name: `vm${vmid}`, type: 'qemu', status: 'stopped', node: 'n1' }))
const RESOURCES = {
  errors: [], next_vmid: 123,
  isos: [{ volid: 'nas:iso/x.iso', name: 'x.iso', size: 1, storage: 'nas' }], templates: [{ volid: 'nas:vztmpl/deb.tar.zst', name: 'deb', size: 1, storage: 'nas' }],
  storages: [{ storage: 'nas', type: 'nfs', content: 'images,iso' }, { storage: 'ct', type: 'dir', content: 'rootdir' }], bridges: [{ iface: 'vmbr0', active: true }],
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
    '/provision/resources': RESOURCES,
    '/nodes': { data: [{ node: 'n1', status: 'online' }, { node: 'n2', status: 'offline' }] },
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
const typeIn = (label: string, value: string) => type(field(label), value)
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

const FIXED = {
  node: 'n1', vmid: 123, name: 'neuve', memory: 2048, cores: 2, disk: 20, bridge: 'vmbr0', start: true,
}

const create = async (type: 'VM' | 'conteneur' = 'VM') => {
  await open(<CreateVmWizard />)
  if (type === 'conteneur') await click('Conteneur LXC')
  await click('Suivant')
  await click(type === 'VM' ? 'x.iso' : 'deb')
  await click('Suivant')
  await typeIn('Nom', 'neuve')
  if (type === 'conteneur') await typeIn('Mot de passe root', 'secret')
  await click('Suivant')
  await click('Suivant')
  await click('Créer')
}

it('creates the VM that was asked for', async () => {
  await create()
  expect(posted).toEqual([{ url: '/clusters/c1/provision', data: { ...FIXED, type: 'qemu', image: 'nas:iso/x.iso', storage: 'nas' } }])
})

it('creates the container that was asked for', async () => {
  await create('conteneur')
  expect(posted[0].data).toEqual({
    ...FIXED, type: 'lxc', image: 'nas:vztmpl/deb.tar.zst', storage: 'ct', password: 'secret', ip: 'dhcp',
  })
})

it('asks for a root password instead of choosing one', async () => {
  await open(<CreateVmWizard />)
  await click('Conteneur LXC')
  await click('Suivant')
  await click('deb')
  await click('Suivant')
  await typeIn('Nom', 'neuve')
  expect(button('Suivant').disabled).toBe(true)
  expect(text()).not.toContain('harmony')
})

it('only offers nodes that are on', async () => {
  await open(<CreateVmWizard />)
  expect([...field('Nœud').querySelectorAll('option')].map(o => o.textContent)).toEqual(['n1'])
})

it('drops the image when the machine type changes', async () => {
  await open(<CreateVmWizard />)
  await click('Suivant')
  await click('x.iso')
  await click('Précédent')
  await click('Conteneur LXC')
  await click('Suivant')
  expect(button('Suivant').disabled).toBe(true)
})

it('announces a created VM only once it exists', async () => {
  await create()
  expect(text()).toContain('La création est en cours')
  await taskEnds('OK')
  expect(text()).toContain('La création est terminée')
})

it('shows why the task failed', async () => {
  await create()
  await taskEnds('boom')
  expect(text()).toContain('La création a échoué')
  expect(text()).toContain('boom')
})

it('shows why a VM was not created, and lets one fix it', async () => {
  replies['/provision'] = refuse(502, 'disque plein')
  await create()
  expect(text()).toContain('La création a échoué')
  expect(text()).toContain('disque plein')
  await click('Modifier')
  expect(button('Créer')).toBeTruthy()
})

it('invents no ISO', async () => {
  replies['/provision/resources'] = refuse(502, 'nœud éteint')
  await open(<CreateVmWizard />)
  await click('Suivant')
  expect(text()).toContain('nœud éteint')
  expect(button('Suivant').disabled).toBe(true)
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
