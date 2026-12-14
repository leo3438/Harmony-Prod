import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { HarmonyUser } from '../api/access/auth'

// Connexion exigée sauf désactivation explicite (à accorder avec HARMONY_AUTH_ENABLED)
export const AUTH_ENABLED = import.meta.env.VITE_AUTH_ENABLED !== 'false'

interface AuthState {
  token: string | null
  user: HarmonyUser | null
  setAuth: (token: string, user: HarmonyUser) => void
  clearAuth: () => void
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      setAuth: (token, user) => set({ token, user }),
      clearAuth: () => set({ token: null, user: null }),
    }),
    { name: 'harmony-auth' }
  )
)
