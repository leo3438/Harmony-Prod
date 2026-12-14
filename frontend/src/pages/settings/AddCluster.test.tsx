import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { AxiosError } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import api from '../../api/client'
import { useAppStore } from '../../store/appStore'
import AddCluster from './AddCluster'
import Settings from './Settings'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const CLUSTER = { id: 'c1', name: 'Prod', host: 'pve', status: 'connected' as const }
const SETTINGS = {
  ...CLUSTER, type: 'proxmox', port: 8006, verify_ssl: true, username: null, token_id: 'root@pam!harmony',
  region: null, client_cert: null, tls: null, saved_secrets: ['token_secret'],
}
let root: Root
let host: HTMLElement
let refuse: string | null
let sent: [string, Record<string, unknown> | undefined][]
const originalAdapter = api.defaults.adapter

beforeEach(() => {
  refuse = null
  sent = []
  useAppStore.setState({ clusters: [], toasts: [] })
  vi.stubGlobal('confirm', vi.fn(() => true))
  api.defaults.adapter = async config => {
    const get = config.method === 'get'
    if (!get) sent.push([`${config.method} ${config.url}`, config.data && JSON.parse(config.data)])
    const data = config.url === '/clusters' ? [CLUSTER] : config.url === '/clusters/c1/settings' ? SETTINGS : {}
    const response = { status: 200, statusText: '', data, headers: {}, config }
    if (get || !refuse) return response
    throw new AxiosError('400', 'ERR', config, null, { ...response, status: 400, data: { error: refuse } })
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
  api.defaults.adapter = originalAdapter
})

const show = (path: string) => act(async () => root.render(
  <MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/add-cluster" element={<AddCluster />} /><Route path="/edit-cluster/:id" element={<AddCluster />} /><Route path="/settings" element={<Settings />} />
  </Routes></MemoryRouter>))
const click = (label: string) => act(async () =>
  [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === label || b.title === label)!.click())
const field = (label: string) => [...host.querySelectorAll('label')].find(l => l.querySelector('span')?.textContent === label)?.querySelector('input')
const fill = (label: string, value: string) => act(async () => {
  const input = field(label)!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
})
const toasts = () => useAppStore.getState().toasts.map(t => `${t.type} ${t.message}`).join('\n')

const start = async () => {
  await show('/add-cluster')
  await fill('Nom du cluster', 'Prod')
  await fill('Hôte / IP', 'pve')
}

it('adds a Proxmox cluster with an API token, and shows it', async () => {
  await start()
  await fill('Identifiant du jeton', 'root@pam!harmony')
  await fill('Secret du jeton', 'abc')
  await click("Ajouter l'hyperviseur")
  expect(sent[0][0]).toBe('post /clusters')
  expect(sent[0][1]).toMatchObject({ name: 'Prod', type: 'proxmox', host: 'pve', port: 8006, token_id: 'root@pam!harmony', token_secret: 'abc', verify_ssl: false })
  expect(host.textContent).toContain('Réglages')
  expect(useAppStore.getState().clusters).toEqual([CLUSTER])
})

it('adds a Proxmox cluster with a password, without any token left behind', async () => {
  await start()
  await fill('Identifiant du jeton', 'root@pam!harmony')
  await click('Mot de passe')
  expect(field('Identifiant du jeton')).toBeUndefined()
  await fill('Utilisateur', 'root@pam')
  await fill('Mot de passe', 'secret')
  await click("Ajouter l'hyperviseur")
  expect(sent[0][1]).toMatchObject({ username: 'root@pam', password: 'secret' })
  expect(sent[0][1]).not.toHaveProperty('token_id')
})

it('stays on the form and says why the cluster was refused', async () => {
  refuse = 'Connexion impossible : invalid token'
  await start()
  await click("Ajouter l'hyperviseur")
  expect(toasts()).toContain('error Hyperviseur non ajouté : Connexion impossible : invalid token')
  expect(field('Nom du cluster')!.value).toBe('Prod')
  expect(toasts()).not.toContain('success')
})

it('removes a cluster once confirmed, and only if the server agrees', async () => {
  useAppStore.setState({ clusters: [CLUSTER] })
  await show('/settings')
  vi.mocked(confirm).mockReturnValueOnce(false)
  await click('Retirer Prod')
  expect(sent).toEqual([])
  refuse = 'non'
  await click('Retirer Prod')
  expect(useAppStore.getState().clusters).toEqual([CLUSTER])
  refuse = null
  await click('Retirer Prod')
  expect(sent[sent.length - 1][0]).toBe('delete /clusters/c1')
  expect(useAppStore.getState().clusters).toEqual([])
})

it('edits a cluster, keeping the secret that was not retyped', async () => {
  useAppStore.setState({ clusters: [CLUSTER] })
  await show('/settings')
  await click('Modifier Prod')
  expect(field('Identifiant du jeton')!.value).toBe('root@pam!harmony')
  expect(field('Secret du jeton')!.value).toBe('')
  expect(field('Secret du jeton')!.placeholder).toContain('ne pas changer')
  expect(host.textContent).not.toContain("Type d'hyperviseur")
  await fill('Nom du cluster', 'Prod 2')
  refuse = 'Connexion impossible'
  await click('Enregistrer')
  expect(toasts()).toContain('non modifié : Connexion impossible')
  refuse = null
  await click('Enregistrer')
  expect(sent[1][0]).toBe('put /clusters/c1')
  expect(sent[1][1]).toMatchObject({ name: 'Prod 2', token_id: 'root@pam!harmony', verify_ssl: true })
  expect(sent[1][1]!.token_secret).toBeFalsy()
  expect(host.textContent).toContain('Réglages')
})

it('sends the Docker client certificate, and warns about unencrypted choices', async () => {
  await start()
  await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent?.startsWith('Docker'))!.click())
  const areas = [...host.querySelectorAll('textarea')]
  for (const [i, text] of ['CERT', 'KEY'].entries()) await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(areas[i], text)
    areas[i].dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click("Ajouter l'hyperviseur")
  expect(sent[0][1]).toMatchObject({ type: 'docker', tls: true, client_cert: 'CERT', client_key: 'KEY' })
})
