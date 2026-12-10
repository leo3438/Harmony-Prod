import axios from 'axios'
import { useAppStore } from '../store/appStore'
import { useAuthStore } from '../store/authStore'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? '/api',
  timeout: 15_000,
  withCredentials: true,
})

api.interceptors.request.use((config) => {
  const { token } = useAuthStore.getState()
  if (token) config.headers['Authorization'] = `Bearer ${token}`
  return config
})

// Session refused by the server: drop it, AuthGuard then redirects to /login.
// Compare tokens so a late 401 from an old session cannot end a newer one.
api.interceptors.response.use(undefined, (error) => {
  const { token, clearAuth } = useAuthStore.getState()
  const sent = error?.config?.headers?.['Authorization']
  if (error?.response?.status === 401 && token && sent === `Bearer ${token}`) clearAuth()

  // Some pages report success even when the server refuses: say so ourselves.
  if (error?.response?.status === 403 && error.config?.method !== 'get') {
    useAppStore.getState().addToast('Action refusée : droits insuffisants', 'error')
  }
  return Promise.reject(error)
})

export default api
