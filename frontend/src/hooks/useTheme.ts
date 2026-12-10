import { useState, useEffect } from 'react'
export function useTheme() {
  const [theme, setTheme] = useState<'dark'|'light'>(() =>
    localStorage.getItem('harmony-theme') as 'dark'|'light' || 'dark'
  )
  useEffect(() => {
    if (theme === 'light') document.documentElement.classList.add('theme-light')
    else document.documentElement.classList.remove('theme-light')
    localStorage.setItem('harmony-theme', theme)
  }, [theme])
  const toggle = () => setTheme(t => t === 'dark' ? 'light' : 'dark')
  return { theme, toggle }
}
