import { beforeEach, describe, expect, it } from 'vitest'
import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import api from './client'
import { useAppStore } from '../store/appStore'
import { useAuthStore } from '../store/authStore'

const user = { id: '1', username: 'admin', role: 'admin' } as never

const respond = (status: number, before?: () => void) => async (config: InternalAxiosRequestConfig) => {
  before?.()
  const response = { status, data: config.headers['Authorization'], statusText: '', headers: {}, config }
  if (status >= 400) throw new AxiosError('refused', undefined, config, null, response)
  return response
}
const token = () => useAuthStore.getState().token

describe('api client', () => {
  beforeEach(() => useAuthStore.getState().clearAuth())

  it('sends the session token', async () => {
    useAuthStore.getState().setAuth('abc', user)
    expect((await api.get('/x', { adapter: respond(200) })).data).toBe('Bearer abc')
  })

  it('sends no header when logged out', async () => {
    expect((await api.get('/x', { adapter: respond(200) })).data).toBeUndefined()
  })

  it('ends the session on 401 and still reports the error', async () => {
    useAuthStore.getState().setAuth('abc', user)
    await expect(api.get('/x', { adapter: respond(401) })).rejects.toThrow()
    expect(token()).toBeNull()
  })

  it.each([403, 404, 500])('keeps the session on %i', async (status) => {
    useAuthStore.getState().setAuth('abc', user)
    await expect(api.get('/x', { adapter: respond(status) })).rejects.toThrow()
    expect(token()).toBe('abc')
  })

  it('ignores a late 401 from a previous session', async () => {
    useAuthStore.getState().setAuth('old', user)
    const relogin = () => useAuthStore.getState().setAuth('new', user)
    await expect(api.get('/x', { adapter: respond(401, relogin) })).rejects.toThrow()
    expect(token()).toBe('new')
  })

  it.each([['post', 1], ['delete', 1], ['get', 0]] as const)(
    'on a refused %s, shows %i toast', async (method, count) => {
      useAppStore.setState({ toasts: [] })
      await expect(api.request({ url: '/x', method, adapter: respond(403) })).rejects.toThrow()
      expect(useAppStore.getState().toasts).toHaveLength(count)
    })
})
