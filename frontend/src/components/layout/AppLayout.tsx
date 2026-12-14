import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { ClusterGate } from './ClusterGate'
import { Sidebar } from './Sidebar'
import { MobileHeader, MobileTabs } from './MobileBars'
import { useTheme } from '../../hooks/useTheme'
import { useAlertCount } from '../../hooks/useAlertCount'
import { CommandPalette } from '../ui/CommandPalette'
import { OnboardingWizard } from '../onboarding/OnboardingWizard'
import { useAppStore } from '../../store/appStore'
import { useAutoNotifications } from '../../hooks/useAutoNotifications'
import { useAuthStore } from '../../store/authStore'
import { adminOnly } from '../../store/roles'
import { ErrorBoundary } from './ErrorBoundary'
import Crashed from '../errors/Crashed'
import Forbidden from '../../pages/errors/Forbidden'

export function AppLayout() {
  const setCommandPaletteOpen = useAppStore(s => s.setCommandPaletteOpen)
  const { theme, toggle } = useTheme()
  const alertCount = useAlertCount()
  const { pathname } = useLocation()
  const user = useAuthStore(s => s.user)
  const [showOnboarding, setShowOnboarding] = useState(
    () => !localStorage.getItem('harmony-onboarding-done')
  )

  // Surveillance automatique SSL / patches / SLA
  useAutoNotifications()

  // ⌘K / Ctrl+K pour ouvrir la palette
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        setCommandPaletteOpen(true)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [setCommandPaletteOpen])

  return (
    <div className="flex h-screen overflow-hidden" style={{ background: 'var(--bg)', color: 'var(--ink)' }}>
      <Sidebar alertCount={alertCount} theme={theme} onToggleTheme={toggle} />
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        <MobileHeader theme={theme} onToggleTheme={toggle} />
        <main className="flex-1 overflow-auto">
          <ClusterGate>
            {/* key : changer de page efface l'erreur de la précédente */}
            <ErrorBoundary key={pathname} fallback={error => <Crashed error={error} />}>
              {adminOnly(user, pathname.replace(/\/+$/, '') || '/') ? <Forbidden /> : <Outlet />}
            </ErrorBoundary>
          </ClusterGate>
        </main>
        <MobileTabs alertCount={alertCount} />
      </div>
      <CommandPalette />
      {showOnboarding && <OnboardingWizard onClose={() => setShowOnboarding(false)} />}
    </div>
  )
}
