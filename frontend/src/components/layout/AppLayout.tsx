import { useEffect, useState } from 'react'
import { Outlet } from 'react-router-dom'
import { ClusterGate } from './ClusterGate'
import { Sidebar } from './Sidebar'
import { MobileHeader, MobileTabs } from './MobileBars'
import { useTheme } from '../../hooks/useTheme'
import { useAlertCount } from '../../hooks/useAlertCount'
import { ToastContainer } from '../ui/ToastContainer'
import { CommandPalette } from '../ui/CommandPalette'
import { OnboardingWizard } from '../onboarding/OnboardingWizard'
import { useAppStore } from '../../store/appStore'
import { useAutoNotifications } from '../../hooks/useAutoNotifications'

export function AppLayout() {
  const setCommandPaletteOpen = useAppStore(s => s.setCommandPaletteOpen)
  const { theme, toggle } = useTheme()
  const alertCount = useAlertCount()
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
          <ClusterGate><Outlet /></ClusterGate>
        </main>
        <MobileTabs alertCount={alertCount} />
      </div>
      <ToastContainer />
      <CommandPalette />
      {showOnboarding && <OnboardingWizard onClose={() => setShowOnboarding(false)} />}
    </div>
  )
}
