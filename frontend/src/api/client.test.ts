import { beforeEach, describe, expect, it } from 'vitest'
import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import api from './client'
import { useAppStore } from '../store/appStore'
import { useAuthStore } from '../store/authStore'

const user = { id: '1', username: 'admin', role: 'admin' } as never

const respond = (status: number, before?: () => void) => async (config: InternalAxiosRequestConfig) => {
  before?.()
  const response = { status, data: config.headers, statusText: '', headers: {}, config }
  if (status >= 400) throw new AxiosError('refused', undefined, config, null, response)
  return response
}
const loggedIn = () => useAuthStore.getState().user !== null

describe('api client', () => {
  beforeEach(() => useAuthStore.getState().clearAuth())

  it('marks every request as coming from Harmony, and never sends a token itself', async () => {
    useAuthStore.getState().setAuth(user)
    for (const method of ['get', 'post', 'delete'] as const) {
      const headers = (await api.request({ url: '/x', method, adapter: respond(200) })).data
      expect(headers['X-Harmony-Request']).toBe('1')
      expect(headers['Authorization']).toBeUndefined()
    }
  })

  it('keeps no token in the browser storage', () => {
    useAuthStore.getState().setAuth(user)
    expect(JSON.stringify(localStorage)).not.toMatch(/token/i)
  })

  it('ends the session on 401 and still reports the error', async () => {
    useAuthStore.getState().setAuth(user)
    await expect(api.get('/x', { adapter: respond(401) })).rejects.toThrow()
    expect(loggedIn()).toBe(false)
  })

  it.each([403, 404, 500])('keeps the session on %i', async (status) => {
    useAuthStore.getState().setAuth(user)
    await expect(api.get('/x', { adapter: respond(status) })).rejects.toThrow()
    expect(loggedIn()).toBe(true)
  })

  it('ignores a late 401 from a previous session', async () => {
    useAuthStore.getState().setAuth(user)
    const relogin = () => useAuthStore.getState().setAuth(user)
    await expect(api.get('/x', { adapter: respond(401, relogin) })).rejects.toThrow()
    expect(loggedIn()).toBe(true)
  })

  it.each([['post', 1], ['delete', 1], ['get', 0]] as const)(
    'on a refused %s, shows %i toast', async (method, count) => {
      useAppStore.setState({ toasts: [] })
      await expect(api.request({ url: '/x', method, adapter: respond(403) })).rejects.toThrow()
      expect(useAppStore.getState().toasts).toHaveLength(count)
    })
})
