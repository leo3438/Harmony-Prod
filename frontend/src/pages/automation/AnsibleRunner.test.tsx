import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '../../api/client'
import { useAppStore } from '../../store/appStore'
import AnsibleRunner from './AnsibleRunner'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: Root
let host: HTMLElement
let replies: Record<string, unknown>
let sent: Record<string, any>
const originalAdapter = api.defaults.adapter

beforeEach(() => {
  useAppStore.setState({ toasts: [] })
  sent = {}
  replies = {
    'get /ansible/playbooks': { playbooks: [{ id: 'pb', name: 'maj', content: '-', created_at: '2026-01-01' }] },
    'get /ansible/jobs': { jobs: [] },
    'get /credentials': [
      { id: 't', name: 'jeton', type: 'api_token', username: '', secret: '***' },
      { id: 'k', name: 'deploiement', type: 'ssh_key', username: 'deploy', secret: '***' }],
    'post /ansible/run': { job_id: 'j' },
  }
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

const button = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === label)!

it('runs a playbook with an SSH account of the vault', async () => {
  await act(async () => root.render(<MemoryRouter><AnsibleRunner /></MemoryRouter>))
  await act(async () => button('Exécuter').click())
  const options = [...host.querySelectorAll('option')].map(o => o.textContent)
  expect(options).toEqual(['deploiement : deploy (clé)'])
  const input = host.querySelector('input[placeholder^="192"]') as HTMLInputElement
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '10.0.0.1')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => button('Lancer').click())
  expect(sent['post /ansible/run']).toEqual({ playbook_id: 'pb', hosts: '10.0.0.1', credential_id: 'k' })
})

it('says when the vault has no SSH account', async () => {
  replies['get /credentials'] = []
  await act(async () => root.render(<MemoryRouter><AnsibleRunner /></MemoryRouter>))
  await act(async () => button('Exécuter').click())
  expect(host.textContent).toContain('Aucun compte SSH dans le coffre')
  expect(button('Lancer').disabled).toBe(true)
})
