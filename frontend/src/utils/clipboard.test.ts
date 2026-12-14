import { beforeEach, expect, it, vi } from 'vitest'
import { useAppStore } from '../store/appStore'
import { copyText } from './clipboard'

const toasts = () => useAppStore.getState().toasts.map(t => `${t.type} ${t.message}`)

beforeEach(() => useAppStore.setState({ toasts: [] }))

it('copies and says so in a toast', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.assign(navigator, { clipboard: { writeText } })
  await copyText('secret', 'Clé copiée')
  expect(writeText).toHaveBeenCalledWith('secret')
  expect(toasts()).toEqual(['success Clé copiée'])
})

it('says when the browser refuses', async () => {
  Object.assign(navigator, { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } })
  await copyText('secret')
  expect(toasts()).toEqual(['error Copie impossible : le navigateur la refuse'])
})
