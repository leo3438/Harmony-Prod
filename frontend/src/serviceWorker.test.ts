import { expect, it, vi } from 'vitest'
import source from '../public/sw.js?raw'
import main from './main.tsx?raw'

it('removes the old service worker and everything it kept', async () => {
  const handlers: Record<string, (e: unknown) => void> = {}
  const self = {
    addEventListener: (name: string, fn: () => void) => { handlers[name] = fn },
    skipWaiting: vi.fn(),
    registration: { unregister: vi.fn() },
  }
  const caches = { keys: async () => ['harmony-v1', 'autre'], delete: vi.fn() }
  new Function('self', 'caches', source)(self, caches)
  handlers.install({})
  let done: Promise<unknown> = Promise.resolve()
  handlers.activate({ waitUntil: (p: Promise<unknown>) => { done = p } })
  await done
  expect(self.skipWaiting).toHaveBeenCalled()
  expect(caches.delete.mock.calls.map(c => c[0])).toEqual(['harmony-v1', 'autre'])
  expect(self.registration.unregister).toHaveBeenCalled()
  expect(handlers.fetch).toBeUndefined()
})

it('is not installed any more', () => {
  expect(main).not.toContain('serviceWorker')
})
