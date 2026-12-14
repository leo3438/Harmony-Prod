import { create } from 'zustand'

export type Theme = 'light' | 'dark'
const KEY = 'harmony-theme'

/** Thème choisi, sinon celui du système */
export function initialTheme(): Theme {
  const saved = localStorage.getItem(KEY)
  if (saved === 'light' || saved === 'dark') return saved
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyTheme(theme: Theme) {
  const root = document.documentElement
  root.classList.toggle('dark', theme === 'dark')
  root.classList.toggle('light', theme === 'light')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#1C1C1B' : '#F2F2EF')
}

interface ThemeState { theme: Theme; toggle: () => void }

/** Un seul thème pour tout l'écran : menu, barre mobile et recherche le partagent */
export const useTheme = create<ThemeState>(set => ({
  theme: initialTheme(),
  toggle: () => set(s => {
    const theme: Theme = s.theme === 'dark' ? 'light' : 'dark'
    localStorage.setItem(KEY, theme)
    applyTheme(theme)
    return { theme }
  }),
}))
