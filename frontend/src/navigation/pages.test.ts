import app from '../App.tsx?raw'
import { expect, it } from 'vitest'
import { ALL_PAGES, norm } from './pages'

it('lists every page of the app, so the search finds them all', () => {
  const routes = [...app.matchAll(/path="([^"]+)"/g)].map(m => m[1])
    .filter(p => !p.includes(':') && !['/login', '/portal', '/console', '*'].includes(p))
  const known = new Set(ALL_PAGES.map(p => p.path))
  expect(routes.filter(r => !known.has(r))).toEqual([])
  expect(ALL_PAGES.filter(p => !routes.includes(p.path)).map(p => p.path)).toEqual([])
})

it('has no duplicate and no long dash in the names', () => {
  const paths = ALL_PAGES.map(p => p.path)
  expect(new Set(paths).size).toBe(paths.length)
  expect(ALL_PAGES.filter(p => p.label.includes('—'))).toEqual([])
})

it('compares without accents', () => {
  expect(norm('Nœuds Réglages')).toBe('noeuds reglages')
})
