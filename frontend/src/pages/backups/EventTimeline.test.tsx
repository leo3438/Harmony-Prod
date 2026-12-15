import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '../../api/client'
import { useAppStore } from '../../store/appStore'
import EventTimeline from './EventTimeline'

// The timeline tells what was done, in French, and filters by type.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: Root
let host: HTMLElement
let asked: string[]
let reply: unknown
const originalAdapter = api.defaults.adapter
const now = new Date().toISOString()
const EVENTS = [
  { id: 'a1', type: 'vm_action', title: 'Démarrage de la machine 101', description: 'par admin',
    cluster_id: 'c1', cluster_name: 'Montpellier', node: 'pve1', vmid: '101', severity: 'success', ts: now },
  { id: 'a2', type: 'backup', title: 'Sauvegarde de la machine 102', description: 'par admin, échec (code 502)',
    cluster_id: 'c1', cluster_name: 'Montpellier', node: null, vmid: '102', severity: 'error', ts: now },
]

beforeEach(() => {
  useAppStore.setState({ clusters: [], selectedCluster: null, toasts: [] })
  asked = []
  reply = EVENTS
  api.defaults.adapter = async config => {
    asked.push(`${config.url}?${new URLSearchParams(config.params).toString()}`)
    if (reply instanceof Error) throw reply
    return { status: 200, statusText: '', data: reply, headers: {}, config }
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

const show = () => act(async () => root.render(<MemoryRouter><EventTimeline /></MemoryRouter>))
const text = () => document.body.textContent ?? ''
const click = (label: string) => act(async () => {
  [...document.querySelectorAll('button')].find(b => b.textContent === label)!.click()
})

it('tells each action and where it happened', async () => {
  await show()
  expect(text()).toContain("Aujourd'hui")
  expect(text()).toContain('Démarrage de la machine 101')
  expect(text()).toContain('par admin · Montpellier · pve1')
  expect(text()).toContain('par admin, échec (code 502) · Montpellier')
  expect(text()).not.toMatch(/POST|vm_action|success/)
})

it('filters by type', async () => {
  await show()
  await click('Sauvegardes')
  expect(text()).toContain('Sauvegarde de la machine 102')
  expect(text()).not.toContain('Démarrage de la machine 101')
  await click('Migrations')
  expect(text()).toContain('Aucun événement sur cette période')
})

it('asks for the chosen period and cluster', async () => {
  useAppStore.setState({ selectedCluster: 'c1' })
  await show()
  await click('30 jours')
  const since = new URLSearchParams(asked[asked.length - 1].split('?')[1]).get('since')!
  const days = (Date.now() - new Date(since).getTime()) / 86400e3
  expect(Math.round(days)).toBe(30)
  expect(asked[asked.length - 1]).toContain('cluster_id=c1')
})

it('says why nothing could be read', async () => {
  reply = new Error('Network Error')
  await show()
  expect(text()).not.toContain('Aucun événement')
  expect(document.querySelector('[role=alert]')).not.toBeNull()
})
