import { RefreshCw, Bell, Search } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useAppStore } from '../../store/appStore'
import { useEffect, useState } from 'react'
import { countActiveAlerts } from '../../api/alerts'

interface Props {
  title: string
  subtitle?: string
  onRefresh?: () => void
  loading?: boolean
}

export function Header({ title, subtitle, onRefresh, loading }: Props) {
  const { clusters, selectedCluster, setSelectedCluster, setCommandPaletteOpen } = useAppStore()
  const navigate = useNavigate()
  const [alertCount, setAlertCount] = useState(0)

  useEffect(() => {
    countActiveAlerts()
      .then(setAlertCount)
      .catch(() => setAlertCount(2)) // demo fallback
    const t = setInterval(() => {
      countActiveAlerts().then(setAlertCount).catch(() => {})
    }, 30000)
    return () => clearInterval(t)
  }, [])

  return (
    <header
      className="flex items-center justify-between px-6 py-3 backdrop-blur"
      style={{ borderBottom: '1px solid #2a2a4a', backgroundColor: 'rgba(13,13,24,0.7)' }}
    >
      <div>
        <h1 className="text-lg font-semibold text-white">{title}</h1>
        {subtitle && <p className="text-xs text-gray-500">{subtitle}</p>}
      </div>

      <div className="flex items-center gap-3">
        {/* Bouton recherche globale */}
        <button
          onClick={() => setCommandPaletteOpen(true)}
          className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-300 transition-colors px-3 py-1.5 rounded-lg"
          style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
        >
          <Search size={13} />
          <span className="hidden sm:inline text-xs">Rechercher…</span>
          <kbd className="hidden sm:inline text-[10px] text-gray-600 px-1 py-0.5 rounded"
               style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}>
            ⌘K
          </kbd>
        </button>

        {clusters.length > 0 && (
          <select
            value={selectedCluster ?? ''}
            onChange={e => setSelectedCluster(e.target.value || null)}
            className="text-gray-200 text-sm rounded-lg px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-harmony-500"
            style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
          >
            <option value="">Tous les clusters</option>
            {clusters.map(c => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.host})
              </option>
            ))}
          </select>
        )}

        {onRefresh && (
          <button
            onClick={onRefresh}
            disabled={loading}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-[#1a1a2e] disabled:opacity-50"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
        )}

        <button
          onClick={() => navigate('/alerts')}
          className="p-1.5 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-[#1a1a2e] relative"
          title="Alertes"
        >
          <Bell size={16} />
          {alertCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center leading-none">
              {alertCount > 9 ? '9+' : alertCount}
            </span>
          )}
        </button>
      </div>
    </header>
  )
}
