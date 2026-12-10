import axios from 'axios'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? '/api',
  timeout: 15_000,
  withCredentials: true,
})

// Attach auth token if stored (zustand persist saves to localStorage under 'harmony-auth')
api.interceptors.request.use((config) => {
  try {
    const raw = localStorage.getItem('harmony-auth')
    const token = raw ? JSON.parse(raw)?.state?.token : null
    if (token) config.headers['Authorization'] = `Bearer ${token}`
  } catch { /* ignore */ }
  return config
})

export default api
