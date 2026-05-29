import { Sun, Moon } from 'lucide-react'
import { useTheme } from '../../hooks/useTheme'
export function ThemeToggle() {
  const { theme, toggle } = useTheme()
  return (
    <button onClick={toggle} title={`Passer en mode ${theme === 'dark' ? 'clair' : 'sombre'}`}
      className="p-2 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-white/5 transition-colors">
      {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  )
}
