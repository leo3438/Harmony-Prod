import { expect, it } from 'vitest'

// Harmony goes to production without any demo data.
it('has no demo data', () => {
  const sources = import.meta.glob('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })
  const found = Object.entries(sources)
    .filter(([path, code]) => !path.includes('.test.') && /demo|démo/i.test(String(code)))
    .map(([path]) => path)
  expect(Object.keys(sources).length).toBeGreaterThan(100)
  expect(found).toEqual([])
})
