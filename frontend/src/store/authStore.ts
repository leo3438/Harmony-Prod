import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { HarmonyUser } from '../api/auth'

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
