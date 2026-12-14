import axios from 'axios'
import { useAppStore } from '../store/appStore'
import { useAuthStore } from '../store/authStore'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? '/api',
  timeout: 15_000,
  withCredentials: true,
  // Le serveur n'accepte le cookie de session pour modifier qu'avec cet en-tête,
  // qu'un autre site ne peut pas ajouter (protection CSRF)
  headers: { 'X-Harmony-Request': '1' },
})

type WithSession = { session?: number }

api.interceptors.request.use((config) => {
  (config as WithSession).session = useAuthStore.getState().session
  return config
})

// Session refused by the server: drop it, AuthGuard then redirects to /login.
// Compare sessions so a late 401 from an old session cannot end a newer one.
api.interceptors.response.use(undefined, (error) => {
  const { user, session, clearAuth } = useAuthStore.getState()
  const sent = (error?.config as WithSession | undefined)?.session
  if (error?.response?.status === 401 && user && sent === session) clearAuth()

  // Some pages report success even when the server refuses: say so ourselves.
  if (error?.response?.status === 403 && error.config?.method !== 'get') {
    useAppStore.getState().addToast('Action refusée : droits insuffisants', 'error')
  }
  return Promise.reject(error)
})

export default api
