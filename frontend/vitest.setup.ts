// Node >= 25 ships its own inert localStorage, which hides the jsdom one
const { jsdom } = globalThis as unknown as { jsdom: { window: Window } }
Object.defineProperty(globalThis, 'localStorage', {
  value: jsdom.window.localStorage,
  configurable: true,
})
