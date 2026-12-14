import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { AxiosError } from 'axios'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import api from '../../api/client'
import { useAppStore } from '../../store/appStore'
import { useAuthStore } from '../../store/authStore'
import Accounts from './Accounts'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const account = (id: string, username: string, extra = {}) =>
  ({ id, username, role: 'viewer', created_at: '', has_totp: false, sso: false, ...extra })
const ACCOUNTS = [
  account('1', 'arnaud', { role: 'admin' }),
  account('2', 'lecteur', { has_totp: true }),
  account('3', 'alix@exemple.fr', { sso: true }),
  account('4', 'acme', { role: 'client' }),
]
let root: Root
let host: HTMLElement
let refuse: string | null
let sent: [string, unknown][]
const originalAdapter = api.defaults.adapter

beforeEach(async () => {
  refuse = null
  sent = []
  vi.stubGlobal('confirm', vi.fn(() => true))
  useAppStore.setState({ toasts: [] })
  useAuthStore.getState().setAuth('t', ACCOUNTS[0] as never)
  api.defaults.adapter = async config => {
    const get = config.method === 'get'
    if (!get) sent.push([`${config.method} ${config.url}`, config.data ? JSON.parse(config.data) : undefined])
    const response = { status: 200, statusText: '', data: get ? ACCOUNTS : {}, headers: {}, config }
    if (get || !refuse) return response
    throw new AxiosError('409', 'ERR', config, null, { ...response, status: 409, data: { error: refuse } })
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(<MemoryRouter><Accounts /></MemoryRouter>))
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  useAuthStore.getState().clearAuth()
  vi.unstubAllGlobals()
  api.defaults.adapter = originalAdapter
})

const row = (name: string) => host.querySelector(`[data-account="${name}"]`)!
const titles = (name: string) => [...row(name).querySelectorAll('button')].map(b => b.title)
const click = (el: Element | null | undefined) => act(async () => (el as HTMLElement).click())
const icon = (name: string, title: string) => click(row(name).querySelector(`[title="${title}"]`))
const choose = (el: Element, value: string) => act(async () => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
})
const toasts = () => useAppStore.getState().toasts.map(t => `${t.type} ${t.message}`).join('\n')

it('offers on each account only what is possible', () => {
  expect(titles('arnaud')).toEqual([])
  expect(row('arnaud').querySelector('select')).toBeNull()
  expect(titles('lecteur')).toEqual(['Changer le mot de passe', 'Couper la 2FA', 'Supprimer'])
  expect(titles('alix@exemple.fr')).toEqual(['Supprimer'])
  expect(row('acme').querySelector('select')).toBeNull()
})

it('creates a read-only account by default', async () => {
  const form = host.querySelector('form')!
  const [name, password] = form.querySelectorAll('input')
  const submit = form.querySelector('button')!
  await choose(name, 'nouveau')
  await choose(password, 'trop-court')
  expect(submit.disabled).toBe(true)
  await choose(password, 'mot-de-passe-long')
  await click(submit)
  expect(sent).toEqual([['post /auth/users', { username: 'nouveau', password: 'mot-de-passe-long', role: 'viewer' }]])
  expect(password.value).toBe('')
})

it('promotes an SSO account', async () => {
  await choose(row('alix@exemple.fr').querySelector('select')!, 'admin')
  expect(sent).toEqual([['patch /auth/users/3', { role: 'admin' }]])
})

it('keeps showing the real role when the change is refused', async () => {
  refuse = 'Il doit rester au moins un admin avec un mot de passe'
  const select = row('lecteur').querySelector('select')!
  await choose(select, 'admin')
  expect(select.value).toBe('viewer')
  expect(toasts()).toContain(refuse)
  expect(toasts()).not.toContain('success')
})

it('changes a password', async () => {
  await icon('lecteur', 'Changer le mot de passe')
  const form = row('lecteur').querySelector('form')!
  await choose(form.querySelector('input')!, 'un-nouveau-mot-de-passe')
  await click(form.querySelector('button'))
  expect(sent).toEqual([['post /auth/users/2/password', { password: 'un-nouveau-mot-de-passe' }]])
  expect(row('lecteur').querySelector('form')).toBeNull()
})

it('turns 2FA off for someone else', async () => {
  await icon('lecteur', 'Couper la 2FA')
  expect(sent[0][0]).toBe('delete /auth/users/2/totp')
})

it('deletes only once confirmed', async () => {
  vi.mocked(confirm).mockReturnValueOnce(false)
  await icon('lecteur', 'Supprimer')
  expect(sent).toEqual([])
  await icon('lecteur', 'Supprimer')
  expect(sent[0][0]).toBe('delete /auth/users/2')
})
