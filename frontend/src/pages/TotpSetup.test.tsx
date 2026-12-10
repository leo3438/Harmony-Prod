import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { AxiosError } from 'axios'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import api from '../api/client'
import { useAppStore } from '../store/appStore'
import TotpSetup from './TotpSetup'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: Root
let host: HTMLElement
let replies: Record<string, [number, unknown]>
let sent: Record<string, unknown>
const originalAdapter = api.defaults.adapter
const SETUP = { secret: 'ABC', qr_uri: '', qr_image_b64: 'data:,', has_totp: false }

beforeEach(() => {
  useAppStore.setState({ toasts: [] })
  sent = {}
  replies = {}
  vi.stubGlobal('confirm', () => true)
  api.defaults.adapter = async config => {
    const call = `${config.method} ${config.url}`
    if (config.data) sent[call] = JSON.parse(config.data)
    const [status, data] = replies[call] ?? [502, { error: 'Panne' }]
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
  vi.unstubAllGlobals()
  api.defaults.adapter = originalAdapter
})

const show = () => act(async () => root.render(<MemoryRouter><TotpSetup /></MemoryRouter>))
const button = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === label)!
const click = (label: string) => act(async () => button(label).click())
const fill = (input: Element, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
})
const password = () => [...host.querySelectorAll('label')].find(l => l.textContent?.includes('Votre mot de passe'))!.querySelector('input')!
const toasts = () => useAppStore.getState().toasts.map(t => `${t.type} ${t.message}`).join('\n')

it('asks for the password to turn 2FA on', async () => {
  replies['get /auth/totp/setup'] = [200, SETUP]
  replies['post /auth/totp/confirm'] = [200, { success: true }]
  await show()
  await click('Activer le 2FA')
  await fill(host.querySelector('input[inputmode=numeric]')!, '123456')
  expect(button("Confirmer l'activation").disabled).toBe(true)
  await fill(password(), 'mon-mot-de-passe')
  await click("Confirmer l'activation")
  expect(sent['post /auth/totp/confirm']).toEqual({ secret: 'ABC', code: '123456', password: 'mon-mot-de-passe' })
  expect(host.textContent).toContain('Actif')
  expect(password().value).toBe('')
})

it('asks for the password to turn 2FA off, and stays on when it is wrong', async () => {
  replies['get /auth/totp/setup'] = [200, { ...SETUP, has_totp: true }]
  replies['post /auth/totp/disable'] = [400, { error: 'Mot de passe incorrect' }]
  await show()
  expect(button('Désactiver le 2FA').disabled).toBe(true)
  await fill(password(), 'faux')
  await click('Désactiver le 2FA')
  expect(toasts()).toContain('Mot de passe incorrect')
  expect(host.textContent).toContain('Actif')
  replies['post /auth/totp/disable'] = [200, { success: true }]
  await click('Désactiver le 2FA')
  expect(sent['post /auth/totp/disable']).toEqual({ password: 'faux' })
  expect(host.textContent).toContain('2FA non activé')
})

it('does not claim 2FA is off when it cannot tell', async () => {
  await show()
  expect(host.textContent).toContain('Panne')
  expect(host.textContent).not.toContain('2FA non activé')
})
