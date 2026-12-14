import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAppStore } from '../../store/appStore'
import { OnboardingWizard } from './OnboardingWizard'
import { Segmented } from '../ui/Segmented'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: Root
let host: HTMLElement
beforeEach(() => { localStorage.clear(); useAppStore.setState({ clusters: [] }); host = document.createElement('div'); document.body.append(host); root = createRoot(host) })
afterEach(() => { act(() => root.unmount()); host.remove() })

const Where = () => <span data-testid="where">{useLocation().pathname}</span>
const show = (onClose = vi.fn()) => {
  act(() => root.render(<MemoryRouter><Routes><Route path="*" element={<><OnboardingWizard onClose={onClose} /><Where /></>} /></Routes></MemoryRouter>))
  return onClose
}
const click = (text: string) => act(() => [...host.querySelectorAll('button')].find(b => b.textContent === text)!.click())

it('walks through the steps with one progress indicator and no emoji', () => {
  show()
  expect(host.textContent).toContain('Étape 1 sur 5')
  click('Suivant')
  expect(host.textContent).toContain('Étape 2 sur 5')
  expect(host.textContent).toContain('Ajouter un cluster')
  click('Retour')
  expect(host.textContent).toContain('Bienvenue sur Harmony')
  expect(host.textContent).not.toMatch(/\p{Extended_Pictographic}/u)
})

it('is not shown again once closed, even when skipped', () => {
  const onClose = show()
  click('Passer le tour')
  expect(onClose).toHaveBeenCalled()
  expect(localStorage.getItem('harmony-onboarding-done')).toBe('1')
})

it('opens the page to add a cluster when there is none', () => {
  show()
  click('Suivant')
  click('Ajouter un cluster')
  expect(host.querySelector('[data-testid=where]')!.textContent).toBe('/add-cluster')
})

it('does not ask for a cluster when there is one', () => {
  useAppStore.setState({ clusters: [{ id: 'c1', name: 'prod', host: 'h', status: 'connected' }] })
  show()
  click('Suivant')
  expect(host.textContent).toContain('Harmony suit déjà un cluster')
  expect([...host.querySelectorAll('button')].map(b => b.textContent)).not.toContain('Ajouter un cluster')
})

it('marks the chosen option of a segmented control', () => {
  const onChange = vi.fn()
  act(() => root.render(<Segmented label="État" value="a" onChange={onChange} options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} />))
  const [a, b] = [...host.querySelectorAll('button')]
  expect(a.getAttribute('aria-pressed')).toBe('true')
  act(() => b.click())
  expect(onChange).toHaveBeenCalledWith('b')
})
