import { afterEach, expect, it, vi } from 'vitest'
import { backendOrigin, oidcRedirectUri } from './backend'

afterEach(() => vi.unstubAllEnvs())

it('is the address of the page by default', () => {
  expect(backendOrigin('/api')).toBe(window.location.origin)
})

it('follows an API hosted elsewhere', () => {
  vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.com/api')
  expect(backendOrigin()).toBe('https://api.example.com')
})

it('replaces a missing or old default SSO callback', () => {
  const expected = `${window.location.origin}/api/auth/oidc/callback`
  for (const saved of [undefined, '', 'http://localhost:5000/api/auth/oidc/callback']) {
    expect(oidcRedirectUri(saved)).toBe(expected)
  }
})

it('keeps a chosen SSO callback', () => {
  const chosen = 'https://harmony.example.com/api/auth/oidc/callback'
  expect(oidcRedirectUri(chosen)).toBe(chosen)
})

it('leaves no hard-coded backend address in the app', () => {
  const sources = import.meta.glob('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })
  expect(Object.keys(sources).length).toBeGreaterThan(50)
  const offenders = Object.entries(sources)
    .filter(([path, code]) => path !== '/src/utils/backend.ts' && !path.includes('.test.') && String(code).includes('localhost:5000'))
    .map(([path]) => path)
  expect(offenders).toEqual([])
})
