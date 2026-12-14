import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { AxiosError } from 'axios'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { useAppStore } from '../../store/appStore'
import api from '../../api/client'
import { useAuthStore } from '../../store/authStore'
import Account from './Account'
import { ToastContainer } from '../../components/ui/ToastContainer'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: Root
let host: HTMLElement
let sent: unknown[]
let reply: [number, unknown]
const originalAdapter = api.defaults.adapter
const USER = { id: '1', username: 'arnaud', role: 'admin' as const, created_at: '2026-12-01 10:00:00', has_totp: false, email: '', display_name: '' }

beforeEach(() => {
  sent = []
  useAppStore.setState({ toasts: [] })
  useAuthStore.setState({ token: 't', user: USER })
  api.defaults.adapter = async config => {
    if (config.method === 'patch') sent.push(JSON.parse(config.data))
    const [status, data] = config.method === 'patch' ? reply : [200, { has_totp: false, secret: '', qr_uri: '', qr_image_b64: '' }]
    const response = { status, statusText: '', data, headers: {}, config }
    if (status < 400) return response
    throw new AxiosError('refused', 'ERR', config, null, response)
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

const show = () => act(async () => root.render(<MemoryRouter><Account /><ToastContainer /></MemoryRouter>))
const input = (label: string) => [...host.querySelectorAll('label')].find(l => l.textContent?.startsWith(label))!.querySelector('input')!
const fill = (el: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const save = () => [...host.querySelectorAll('button')].find(b => b.textContent === 'Enregistrer')!

it('saves the name, display name and e-mail, and keeps the session', async () => {
  reply = [200, { user: { ...USER, username: 'arnaud.r', email: 'a@exemple.fr' } }]
  await show()
  expect(save().disabled).toBe(true)
  await fill(input('Nom de compte'), 'arnaud.r')
  await fill(input('Adresse e-mail'), 'a@exemple.fr')
  await act(async () => save().click())
  expect(sent).toEqual([{ username: 'arnaud.r', display_name: '', email: 'a@exemple.fr' }])
  expect(useAuthStore.getState().user?.username).toBe('arnaud.r')
  expect(useAuthStore.getState().token).toBe('t')
  expect(host.textContent).toContain('Profil enregistré')
})

it('shows why the server refuses', async () => {
  reply = [409, { error: 'Le nom « admin » est déjà pris' }]
  await show()
  await fill(input('Nom de compte'), 'admin')
  await act(async () => save().click())
  expect(host.textContent).toContain('Profil non enregistré : Le nom « admin » est déjà pris')
  expect(useAuthStore.getState().user?.username).toBe('arnaud')
})

it('locks the name and hides the password of a directory account', async () => {
  useAuthStore.setState({ user: { ...USER, external: true } })
  await show()
  expect(input('Nom de compte').disabled).toBe(true)
  expect(host.textContent).not.toContain('Mot de passe actuel')
  expect(host.textContent).toContain("vient de l'annuaire")
})
