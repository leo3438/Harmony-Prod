import { useState } from 'react'
import { Server, RefreshCw, Loader2, CalendarClock } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { useClusterNodes } from '../hooks/useClusterNodes'
import { useFetch } from '../hooks/useFetch'
import { LoadError } from '../components/ui/LoadError'

// ── Types ─────────────────────────────────────────────────────────────────────

interface CronEntry {
  id: string
  node: string
  user: string
  schedule: string
  command: string
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function CronManager() {
  const { clusters, selectedCluster } = useAppStore()
  const cluster = selectedCluster ?? clusters[0]?.id ?? ''
  const nodes = ['all', ...useClusterNodes(cluster)]
  const [selectedNode, setSelectedNode] = useState('all')
  const { data, error, loading, reload } = useFetch<CronEntry[]>(
    cluster ? `/crons/${cluster}${selectedNode === 'all' ? '' : `?node=${encodeURIComponent(selectedNode)}`}` : null)
  const crons = data ?? []

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-harmony-500/20 flex items-center justify-center">
            <CalendarClock size={18} className="text-harmony-400" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Tâches planifiées (cron)</h1>
            <p className="text-xs text-gray-400">{crons.length} tâche(s) planifiée(s) sur les nœuds, en lecture seule</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={reload} className="px-3 py-2 rounded-lg bg-[#2a2a4a] text-gray-300 hover:bg-[#3a3a5a] transition-colors flex items-center gap-2 text-sm" disabled={loading}>
            {loading ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
          </button>
        </div>
      </div>

      {/* Node filter */}
      <div className="flex gap-2">
        {nodes.map(n => (
          <button
            key={n}
            onClick={() => setSelectedNode(n)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5 ${
              selectedNode === n ? 'bg-harmony-500 text-white' : 'bg-[#2a2a4a] text-gray-300 hover:bg-[#3a3a5a]'
            }`}
          >
            {n !== 'all' && <Server size={13} />}
            {n === 'all' ? 'Tous les nœuds' : n}
          </button>
        ))}
      </div>

      <LoadError message={error} />

      {/* Table */}
      <div className="card border border-[#2a2a4a] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#2a2a4a] text-xs text-gray-400 uppercase tracking-wide">
                <th className="text-left px-4 py-3">Horaire</th>
                <th className="text-left px-4 py-3">Commande</th>
                <th className="text-left px-4 py-3">Utilisateur</th>
                <th className="text-left px-4 py-3">Nœud</th>
              </tr>
            </thead>
            <tbody>
              {crons.map(cron => (
                <tr key={cron.id} className="border-b border-[#2a2a4a]/50 transition-colors hover:bg-white/[0.02]">
                  <td className="px-4 py-2.5">
                    <span className="font-mono text-xs text-harmony-300 bg-harmony-500/10 px-2 py-1 rounded whitespace-nowrap">
                      {cron.schedule}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-gray-300 break-all">{cron.command}</td>
                  <td className="px-4 py-2.5 text-xs text-gray-300">{cron.user}</td>
                  <td className="px-4 py-2.5 text-xs text-gray-400">{cron.node}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {crons.length === 0 && !error && !loading && (
          <div className="text-center py-10 text-gray-500 text-sm">Aucune tâche planifiée.</div>
        )}
      </div>
    </div>
  )
}
