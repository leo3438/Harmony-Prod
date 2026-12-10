import { expect, it } from 'vitest'
import remaining from './noDemo.remaining.json'

// Harmony goes to production without any demo data. This list may only shrink:
// remove a file from it once its demo data is gone.
it('adds no demo data', () => {
  const sources = import.meta.glob('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })
  const found = Object.entries(sources)
    .filter(([path, code]) => !path.includes('.test.') && /demo|démo/i.test(String(code)))
    .map(([path]) => path.replace('/src/', ''))
    .sort()
  expect(found.length).toBeLessThan(100)
  expect(found).toEqual(remaining)
})
