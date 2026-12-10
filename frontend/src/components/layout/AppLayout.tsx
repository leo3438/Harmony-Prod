import { useEffect, useState } from 'react'
import { Outlet } from 'react-router-dom'
import { Menu } from 'lucide-react'
import { ClusterGate } from './ClusterGate'
import { Sidebar } from './Sidebar'
import { ToastContainer } from '../ui/ToastContainer'
import { CommandPalette } from '../ui/CommandPalette'
import { OnboardingWizard } from '../onboarding/OnboardingWizard'
import { useAppStore } from '../../store/appStore'
import { useAutoNotifications } from '../../hooks/useAutoNotifications'

export function AppLayout() {
  const setCommandPaletteOpen = useAppStore(s => s.setCommandPaletteOpen)
  const [mobileOpen, setMobileOpen] = useState(false)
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

  // Fermer la sidebar mobile quand on change de taille
  useEffect(() => {
    const handler = () => {
      if (window.innerWidth >= 768) setMobileOpen(false)
    }
    window.addEventListener('resize', handler)
    return () => window.removeEventListener('resize', handler)
  }, [])

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Overlay sombre mobile */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 md:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar : masquée par défaut sur mobile, fixée en overlay si ouverte */}
      <div className={`
        fixed inset-y-0 left-0 z-50 md:relative md:z-auto md:block
        transition-transform duration-200
        ${mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
      `}>
        <Sidebar onMobileClose={() => setMobileOpen(false)} isMobileOpen={mobileOpen} />
      </div>

      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        {/* Bouton hamburger mobile */}
        <div className="flex items-center px-4 py-3 md:hidden" style={{ borderBottom: '1px solid #2a2a4a', backgroundColor: '#0d0d18' }}>
          <button
            onClick={() => setMobileOpen(true)}
            className="text-gray-400 hover:text-gray-200 transition-colors"
            aria-label="Ouvrir le menu"
          >
            <Menu size={22} />
          </button>
          <span className="ml-3 font-semibold text-sm text-white">
            Harmony
          </span>
        </div>

        <main className="flex-1 overflow-auto">
          <ClusterGate><Outlet /></ClusterGate>
        </main>
      </div>
      <ToastContainer />
      <CommandPalette />
      {showOnboarding && <OnboardingWizard onClose={() => setShowOnboarding(false)} />}
    </div>
  )
}
