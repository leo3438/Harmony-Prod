import { NavLink } from 'react-router-dom'
import { useAppStore } from '../../store/appStore'
import type { Theme } from '../../hooks/useTheme'
import { AlertsIcon, BackupsIcon, HomeIcon, Logo, MachinesIcon, MoonIcon, PagesIcon, SearchIcon, SunIcon } from './icons'
import { Swap } from '../ui/Swap'

const icoBtn = 'inline-flex items-center justify-center'
const ico = { width: 44, height: 44, borderRadius: 4, color: 'var(--ink2)', background: 'none', border: 0, cursor: 'pointer' }

/** Barre du haut sur téléphone */
export function MobileHeader({ theme, onToggleTheme }: { theme: Theme; onToggleTheme: () => void }) {
  const setCommandPaletteOpen = useAppStore(s => s.setCommandPaletteOpen)
  return (
    <header className="md:hidden flex items-center flex-shrink-0"
      style={{ gap: 10, height: 56, padding: '0 6px 0 16px', borderBottom: '1px solid var(--line)', background: 'var(--side)' }}>
      <Logo />
      <span style={{ fontWeight: 600, fontSize: 17, flexGrow: 1 }}>Harmony</span>
      <button type="button" className={icoBtn} style={ico} aria-label="Rechercher" onClick={() => setCommandPaletteOpen(true)}>
        <SearchIcon size={18} />
      </button>
      <button type="button" className={icoBtn} style={ico} onClick={onToggleTheme}
        aria-label={theme === 'dark' ? 'Thème clair' : 'Thème sombre'}>
        <Swap>{theme === 'dark' ? <SunIcon /> : <MoonIcon />}</Swap>
      </button>
    </header>
  )
}

const TABS = [
  { to: '/', label: 'Accueil', Icon: HomeIcon },
  { to: '/vms', label: 'Machines', Icon: MachinesIcon },
  { to: '/backup-history', label: 'Sauvegardes', Icon: BackupsIcon },
  { to: '/alerts', label: 'Alertes', Icon: AlertsIcon },
  { to: '/pages', label: 'Pages', Icon: PagesIcon },
]

/** Barre du bas sur téléphone */
export function MobileTabs({ alertCount }: { alertCount: number }) {
  return (
    <nav aria-label="Navigation principale" className="md:hidden flex flex-shrink-0"
      style={{ borderTop: '1px solid var(--line)', background: 'var(--side)', paddingBottom: 'max(8px, env(safe-area-inset-bottom))' }}>
      {TABS.map(({ to, label, Icon }) => (
        <NavLink key={to} to={to} end={to === '/'}
          className="flex flex-col items-center justify-center relative"
          style={({ isActive }) => ({
            flex: '1 1 0', gap: 3, minHeight: 56, fontSize: 12, textDecoration: 'none',
            color: isActive ? 'var(--acc)' : 'var(--mut)', fontWeight: isActive ? 500 : 400,
          })}>
          <Icon />{label}
          {to === '/alerts' && alertCount > 0 && (
            <span style={{ position: 'absolute', top: 6, left: '52%', fontSize: 11, fontWeight: 600, color: 'var(--onErr)', background: 'var(--err)', borderRadius: 4, padding: '0 5px' }}>
              {alertCount}
            </span>
          )}
        </NavLink>
      ))}
    </nav>
  )
}
