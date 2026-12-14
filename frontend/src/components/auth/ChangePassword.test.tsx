import { act } from 'react'
import { AxiosError } from 'axios'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { useAppStore } from '../../store/appStore'
import api from '../../api/client'
import { useAuthStore } from '../../store/authStore'
import { ChangePassword } from './ChangePassword'
import { ToastContainer } from '../ui/ToastContainer'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const USER = { id: '1', username: 'arnaud', role: 'admin' as const, created_at: '', has_totp: false }
const originalAdapter = api.defaults.adapter

let root: Root
let host: HTMLElement
let posted: any[]
let refusal: string | null

beforeEach(() => {
  useAppStore.setState({ toasts: [] })
  useAuthStore.getState().setAuth(USER)
  posted = []
  refusal = null
  api.defaults.adapter = async config => {
    posted.push({ url: config.url, data: JSON.parse(config.data) })
    const response = { status: 200, statusText: '', headers: {}, config, data: { user: USER } as any }
    if (refusal) throw new AxiosError('', '', config, null, { ...response, status: 400, data: { error: refusal, field: 'current_password' } })
    return response
  }
  host = document.createElement('div')
  root = createRoot(host)
  act(() => root.render(<><ChangePassword /><ToastContainer /></>))
})
afterEach(() => {
  act(() => root.unmount())
  api.defaults.adapter = originalAdapter
  useAuthStore.getState().clearAuth()
})

const inputs = () => [...host.querySelectorAll('input')]
const button = () => host.querySelector('button')!
const fill = (...values: string[]) => act(() => values.forEach((v, i) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(inputs()[i], v)
  inputs()[i].dispatchEvent(new Event('input', { bubbles: true }))
}))
const submit = () => act(async () => {
  host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
})

it('changes the password and stays logged in', async () => {
  const before = useAuthStore.getState().session
  fill('ancien', 'nouveau-mot-de-passe', 'nouveau-mot-de-passe')
  await submit()
  expect(posted).toEqual([{ url: '/auth/change-password', data: { current_password: 'ancien', new_password: 'nouveau-mot-de-passe' } }])
  expect(useAuthStore.getState().session).toBe(before + 1) // nouvelle session, ouverte par le serveur
  expect(host.textContent).toContain('Mot de passe changé')
  expect(inputs().map(i => i.value)).toEqual(['', '', ''])
})

it('shows why it was refused, without logging out', async () => {
  refusal = 'Mot de passe actuel incorrect'
  fill('faux', 'nouveau-mot-de-passe', 'nouveau-mot-de-passe')
  await submit()
  expect(host.textContent).toContain('Mot de passe actuel incorrect')
  expect(inputs().map(i => i.getAttribute('aria-invalid'))).toEqual(['true', 'false', 'false'])
  expect(host.textContent).not.toContain('Mot de passe changé')
  expect(useAuthStore.getState().user).toEqual(USER)
})

it.each([
  [['', 'nouveau-mot-de-passe', 'nouveau-mot-de-passe'], 'Saisissez votre mot de passe actuel'],
  [['ancien', 'court', 'court'], 'au moins 12 caractères'],
  [['ancien', 'nouveau-mot-de-passe', 'autre-mot-de-passe'], 'Les deux nouveaux mots de passe sont différents'],
])('says why an incomplete form is not sent (%s)', async (values, reason) => {
  fill(...values)
  expect(button().disabled).toBe(false)
  await submit()
  expect(posted).toEqual([])
  expect(host.textContent).toContain(reason)
  expect(inputs().map(i => i.getAttribute('aria-invalid'))).toContain('true')
})
