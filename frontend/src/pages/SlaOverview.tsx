import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useEffect, useState } from 'react'
import { Header } from '../components/layout/Header'
import { getSlaOverview } from '../api/sysadmin'
import type { SlaEntry } from '../api/sysadmin'
import { useAppStore } from '../store/appStore'
import { Activity, TrendingDown, AlertTriangle, CheckCircle } from 'lucide-react'

const CARD = { backgroundColor: '#16162a', border: '1px solid #2a2a4a' }

const duration = (min: number) => min < 60 ? `${min} min` : min < 2880 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / 1440)} j`

function UptimeBadge({ pct }: { pct: number }) {
  const color = pct >= 99.9 ? '#10b981' : pct >= 99 ? '#f59e0b' : pct >= 95 ? '#f97316' : '#ef4444'
  return (
    <span className="text-xs font-bold font-mono px-2 py-0.5 rounded"
      style={{ color, backgroundColor: `${color}20`, border: `1px solid ${color}40` }}>
      {pct.toFixed(2)}%
    </span>
  )
}

export default function SlaOverview() {
  const { clusters, selectedCluster } = useAppStore()
  const activeCluster = selectedCluster ?? clusters[0]?.id
  const [data, setData] = useState<SlaEntry[]>([])
  const [days, setDays] = useState(30)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = () => {
    setLoading(true)
    getSlaOverview(activeCluster, days)
      .then(r => { setData(r); setError(null) })
      .catch(e => { setData([]); setError(errorMessage(e)) })
      .finally(() => setLoading(false))
  }
  useEffect(() => { load() }, [activeCluster, days])

  // A machine that never ran is off on purpose: it would only blur the figures
  const running = data.filter(d => !d.always_down)
  const avgUptime = running.length ? running.reduce((s, d) => s + d.uptime_pct, 0) / running.length : null
  const critical = running.filter(d => d.uptime_pct < 99)
  const perfect = running.filter(d => d.uptime_pct >= 99.9)

  return (
    <div className="flex flex-col h-full">
      <Header title="SLA & Uptime" loading={loading} onRefresh={load} />
      <div className="flex-1 overflow-auto p-6 space-y-6">
        <LoadError message={error} />
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">SLA & Disponibilité</h1>
            <p className="text-sm text-gray-400 mt-0.5">Part du temps où chaque VM tournait, mesurée chaque minute. Un arrêt voulu compte aussi.
              Quand Harmony ou le cluster ne répond pas, rien n'est compté.</p>
          </div>
          <select value={days} onChange={e => setDays(Number(e.target.value))}
            className="text-sm text-gray-200 rounded-lg px-3 py-2 outline-none focus:ring-1 focus:ring-harmony-500"
            style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}>
            <option value={7}>7 jours</option>
            <option value={30}>30 jours</option>
            <option value={90}>90 jours</option>
          </select>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Uptime moyen', value: avgUptime === null ? '—' : `${avgUptime.toFixed(2)}%`, icon: Activity, color: '#10b981' },
            { label: 'VMs à 99,9 % ou plus', value: error ? '—' : String(perfect.length), icon: CheckCircle, color: '#10b981' },
            { label: 'VMs sous 99 %', value: error ? '—' : String(critical.length), icon: AlertTriangle, color: '#ef4444' },
            { label: 'Total VMs', value: error ? '—' : String(data.length), icon: TrendingDown, color: '#6366f1' },
          ].map(({ label, value, icon: Icon, color }) => (
            <div key={label} className="rounded-xl p-4" style={CARD}>
              <div className="flex items-center gap-2 mb-2">
                <Icon size={14} style={{ color }} />
                <span className="text-xs text-gray-400">{label}</span>
              </div>
              <p className="text-2xl font-bold" style={{ color }}>{value}</p>
            </div>
          ))}
        </div>

        {/* Table */}
        <div className="rounded-xl overflow-hidden" style={CARD}>
          <table className="w-full text-sm">
            <thead>
              <tr style={{ borderBottom: '1px solid #2a2a4a', backgroundColor: '#0f0f1a' }}>
                {['VM', 'Cluster', 'Uptime', 'Mesuré', 'Downtime', 'Incidents', 'Dernier incident'].map(h => (
                  <th key={h} className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wider">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...data].sort((a, b) => a.uptime_pct - b.uptime_pct).map(row => (
                <tr key={`${row.cluster_id}-${row.vmid}`} style={{ borderBottom: '1px solid rgba(42,42,74,0.5)' }}
                  className="hover:bg-white/5 transition-colors">
                  <td className="px-4 py-3">
                    <p className="text-gray-200 font-medium">{row.vm_name}</p>
                    <p className="text-xs text-gray-500">#{row.vmid}</p>
                  </td>
                  <td className="px-4 py-3 text-gray-400 text-xs font-mono">{clusters.find(c => c.id === row.cluster_id)?.name ?? row.cluster_id}</td>
                  <td className="px-4 py-3">{row.always_down ? <span className="text-xs text-gray-500">toujours arrêtée</span> : <UptimeBadge pct={row.uptime_pct} />}</td>
                  <td className="px-4 py-3 text-xs text-gray-500">{duration(row.measured_min)}</td>
                  <td className="px-4 py-3">
                    <span className={`text-sm ${row.downtime_min > 0 ? 'text-orange-400' : 'text-gray-500'}`}>
                      {row.downtime_min > 0 ? duration(row.downtime_min) : '—'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`text-sm font-mono ${row.incidents > 0 ? 'text-red-400' : 'text-gray-500'}`}>
                      {row.incidents}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500">
                    {row.last_down ? new Date(row.last_down).toLocaleString('fr-FR') : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.length === 0 && !loading && !error && (
            <div className="text-center py-12 text-gray-500">
              <Activity size={32} className="mx-auto mb-3 text-gray-700" />
              <p>Aucune mesure pour le moment : les premières arrivent après deux minutes</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
