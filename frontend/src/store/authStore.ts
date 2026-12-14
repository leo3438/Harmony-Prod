import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { HarmonyUser } from '../api/access/auth'

// Connexion exigée sauf désactivation explicite (à accorder avec HARMONY_AUTH_ENABLED)
export const AUTH_ENABLED = import.meta.env.VITE_AUTH_ENABLED !== 'false'

// Ancienne version : elle gardait aussi le jeton de session, qui ne vit plus que dans le cookie
localStorage.removeItem('harmony-auth')

interface AuthState {
  /** Compte connecté. Le jeton reste dans un cookie que le code de la page ne lit pas. */
  user: HarmonyUser | null
  /** Change à chaque connexion : une réponse d'une session précédente ne ferme pas la nouvelle */
  session: number
  setAuth: (user: HarmonyUser) => void
  updateUser: (user: HarmonyUser) => void
  clearAuth: () => void
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      session: 0,
      setAuth: (user) => set(s => ({ user, session: s.session + 1 })),
      updateUser: (user) => set({ user }),
      clearAuth: () => set({ user: null }),
    }),
    { name: 'harmony-user' }
  )
)
