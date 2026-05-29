import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { ArmonyUser } from '../api/auth'

interface AuthState {
  token: string | null
  user: ArmonyUser | null
  setAuth: (token: string, user: ArmonyUser) => void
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
    { name: 'armony-auth' }
  )
)
