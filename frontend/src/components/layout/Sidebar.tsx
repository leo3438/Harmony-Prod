import { NavLink, useNavigate } from 'react-router-dom'
import { useAppStore } from '../../store/appStore'
import { useAuthStore } from '../../store/authStore'
import { logout } from '../../api/access/auth'
import { canOpen } from '../../store/roles'
import { ALL_PAGES_PAGE, MAIN_PAGES, SETTINGS_PAGE } from '../../navigation/pages'
import type { Theme } from '../../hooks/useTheme'
import { Logo, SearchIcon } from './icons'
import { LogOut, Moon, Sun } from '../ui/icon'
import { Swap } from '../ui/Swap'

interface Props {
  alertCount: number
  theme: Theme
  onToggleTheme: () => void
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

/** Menu de gauche (ordinateur), comme la maquette */
export function Sidebar({ alertCount, theme, onToggleTheme }: Props) {
  const setCommandPaletteOpen = useAppStore(s => s.setCommandPaletteOpen)
  const { user, clearAuth } = useAuthStore(s => ({ user: s.user, clearAuth: s.clearAuth }))
  const navigate = useNavigate()

  const handleLogout = async () => {
    try { await logout() } catch { /* la session locale est fermée quand même */ }
    clearAuth()
    navigate('/login')
  }

  const link = ({ isActive }: { isActive: boolean }) => 'nav' + (isActive ? ' active' : '')

  return (
    <nav aria-label="Navigation principale" className="hidden md:flex flex-col h-full flex-shrink-0 overflow-y-auto"
      style={{ width: 220, background: 'var(--side)', borderRight: '1px solid var(--line)', padding: '20px 14px', gap: 20, boxSizing: 'border-box' }}>
      <div className="flex items-center" style={{ gap: 10, fontWeight: 600, fontSize: 17, padding: '0 10px' }}>
        <Logo />Harmony
      </div>

      <button type="button" className="btn" onClick={() => setCommandPaletteOpen(true)}
        style={{ justifyContent: 'flex-start', padding: '0 10px', color: 'var(--mut)', fontWeight: 400 }}>
        <SearchIcon />
        <span style={{ flexGrow: 1, textAlign: 'left' }}>Rechercher</span>
        <span className="mono" style={{ fontSize: 12 }}>{isMac ? '⌘K' : 'Ctrl K'}</span>
      </button>

      <div className="flex flex-col" style={{ gap: 2 }}>
        {MAIN_PAGES.filter(p => canOpen(user, p.path)).map(p => (
          <NavLink key={p.path} to={p.path} end={p.path === '/'} className={link}>
            {p.label}
            {p.path === '/alerts' && alertCount > 0 && (
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--onErr)', background: 'var(--err)', borderRadius: 9, padding: '1px 7px' }}>
                {alertCount}
              </span>
            )}
          </NavLink>
        ))}
        <NavLink to={ALL_PAGES_PAGE.path} className={link} style={({ isActive }) => (isActive ? undefined : { color: 'var(--mut)' })}>{ALL_PAGES_PAGE.label}</NavLink>
      </div>

      <div style={{ flexGrow: 1 }} />

      <div className="flex flex-col" style={{ gap: 2, borderTop: '1px solid var(--line)', paddingTop: 14 }}>
        {canOpen(user, SETTINGS_PAGE.path) && (
          <NavLink to={SETTINGS_PAGE.path} className={link}>{SETTINGS_PAGE.label}</NavLink>
        )}
        <div className="flex items-center" style={{ gap: 4 }}>
          {user
            ? <NavLink to="/account" className={link} style={{ flexGrow: 1, minWidth: 0 }} title="Mon compte">
                <span className="truncate">{user.display_name || user.username}</span>
              </NavLink>
            : <span style={{ flexGrow: 1 }} />}
          <button type="button" className="iconbtn" onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre'}
            title={theme === 'dark' ? 'Thème clair' : 'Thème sombre'}>
            <Swap>{theme === 'dark' ? <Sun key="sun" size={18} /> : <Moon key="moon" size={18} />}</Swap>
          </button>
          {user && (
            <button type="button" className="iconbtn" onClick={handleLogout} aria-label="Se déconnecter" title="Se déconnecter">
              <LogOut size={18} />
            </button>
          )}
        </div>
      </div>
    </nav>
  )
}
