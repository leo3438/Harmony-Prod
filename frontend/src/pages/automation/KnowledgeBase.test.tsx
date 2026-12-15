import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { AxiosError } from 'axios'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '../../api/client'
import KnowledgeBase from './KnowledgeBase'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: Root
let host: HTMLElement
let asked: string[]
const originalAdapter = api.defaults.adapter
const OFF = 'Le plugin Zammad est désactivé. Activez-le dans la page Plugins.'

function serve(pluginOn: boolean) {
  api.defaults.adapter = async config => {
    asked.push(config.url ?? '')
    const data = config.url === '/kb/stats' ? { tickets_indexed: 12 }
      : config.url === '/kb/config' ? { llm_provider: 'none' } : []
    const response = { status: 200, statusText: '', data, headers: {}, config }
    if (pluginOn) return response
    throw new AxiosError('503', 'ERR', config, null,
      { ...response, status: 503, data: { error: OFF, code: 'plugin_disabled' } })
  }
}

beforeEach(() => {
  asked = []
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  api.defaults.adapter = originalAdapter
})

const show = () => act(async () => root.render(<MemoryRouter><KnowledgeBase /></MemoryRouter>))
const view = () => [...host.querySelectorAll('[role=group][aria-label="Vue"] button')]

it('switches its views with the selector and reads the articles when asked', async () => {
  serve(true)
  await show()
  expect(view().map(b => b.textContent)).toEqual(['Recherche', 'Assistant', 'Articles', 'Configuration'])
  expect(host.textContent).toContain('12 tickets indexés')
  expect(asked).not.toContain('/kb/articles')
  await act(async () => (view()[2] as HTMLElement).click())
  expect(asked).toContain('/kb/articles')
  expect(host.textContent).not.toMatch(/Chatbot|Articles KB/)
})

it('says once, in words, that the plugin is off', async () => {
  serve(false)
  await show()
  expect(host.textContent).toContain(OFF)
  expect(host.textContent!.split(OFF)).toHaveLength(2)
  expect(host.textContent).not.toContain('plugin_disabled')
})
