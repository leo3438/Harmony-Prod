import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { Moon, Sun } from './icon'
import { Swap } from './Swap'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

it('animates an icon only when it replaces another', () => {
  const host = document.createElement('div')
  const root = createRoot(host)
  const show = (dark: boolean, n: number) => act(() => root.render(
    <span data-n={n}><Swap>{dark ? <Sun size={18} /> : <Moon size={18} />}</Swap></span>))
  show(false, 1)
  show(false, 2)
  expect(host.querySelector('svg')!.getAttribute('class')).not.toContain('ico-swap')
  show(true, 3)
  expect(host.querySelector('svg')!.getAttribute('class')).toContain('ico-swap')
  act(() => root.unmount())
})
