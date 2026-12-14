import { useState } from 'react'
import {
  Activity, Play, Square, RotateCw, Server, CheckCircle2,
  XCircle, AlertCircle, Loader2, RefreshCw
} from '../components/ui/icon'
import { useAppStore } from '../store/appStore'
import { useNodeChoice } from '../hooks/useNodeChoice'
import { useFetch } from '../hooks/useFetch'
import { LoadError } from '../components/ui/LoadError'
import api from '../api/client'
import { errorMessage } from '../api/errors'

// ── Types ─────────────────────────────────────────────────────────────────────

interface ServiceEntry {
  name: string
  status: 'active' | 'inactive' | 'failed'
  enabled: boolean
}

type Filter = 'all' | 'active' | 'inactive' | 'failed'

// ── Helpers ───────────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: ServiceEntry['status'] }) {
  if (status === 'active')
    return <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded bg-green-900/50 text-green-300"><CheckCircle2 size={11} />active</span>
  if (status === 'failed')
    return <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded bg-red-900/50 text-red-300"><XCircle size={11} />failed</span>
  return <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded bg-gray-700/60 text-gray-400"><AlertCircle size={11} />inactive</span>
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function SystemdServices() {
  const { addToast } = useAppStore()
  const { cluster, nodes, node, setNode, nodesError } = useNodeChoice()
  const { data, error, loading, reload } = useFetch<ServiceEntry[]>(node ? `/systemd/${cluster}/${node}` : null)
  const services = data ?? []
  const [filter, setFilter]             = useState<Filter>('all')
  const [actioning, setActioning]       = useState<string | null>(null)

  async function runAction(name: string, action: 'start' | 'stop' | 'restart') {
    setActioning(`${name}-${action}`)
    try {
      await api.post(`/systemd/${cluster}/${node}/${name}/action`, { action })
      addToast(`${action} → ${name}`, 'success')
      reload()
    } catch (e) {
      addToast(`${action} ${name} : ${errorMessage(e)}`, 'error')
    } finally {
      setActioning(null)
    }
  }

  const filtered = services.filter(s => filter === 'all' || s.status === filter)
  const active   = services.filter(s => s.status === 'active').length
  const inactive = services.filter(s => s.status === 'inactive').length
  const failed   = services.filter(s => s.status === 'failed').length

  return (
    <div className="px-4 pt-5 pb-16 md:px-6 md:pt-8 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-harmony-500/20 flex items-center justify-center">
            <Activity size={18} className="text-harmony-400" />
          </div>
          <div>
            <h1 className="text-[22px] md:text-[26px] font-semibold flex items-center gap-2" style={{ margin: 0, color: 'var(--ink)' }}>Services systemd</h1>
            <p className="text-xs text-gray-400">{cluster} · {node}</p>
          </div>
        </div>
        <button onClick={reload} className="btn bp" disabled={loading}>
          {loading ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
          Actualiser
        </button>
      </div>

      {/* Node selector */}
      <div className="flex gap-2">
        {nodes.map(n => (
          <button
            key={n}
            onClick={() => setNode(n)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5 ${
              node === n
                ? 'bg-harmony-500 text-on'
                : 'bg-[var(--line)] text-gray-300 hover:bg-[var(--ctl)]'
            }`}
          >
            <Server size={13} />{n}
          </button>
        ))}
      </div>

      <LoadError message={nodesError ?? error} />

      {/* KPIs */}
      <div className="grid grid-cols-3 gap-4">
        <div className="card p-4 border border-[var(--line)]">
          <div className="text-2xl font-bold text-green-400">{active}</div>
          <div className="text-xs text-gray-400 mt-1">Services actifs</div>
        </div>
        <div className="card p-4 border border-[var(--line)]">
          <div className="text-2xl font-bold text-gray-400">{inactive}</div>
          <div className="text-xs text-gray-400 mt-1">Inactifs</div>
        </div>
        <div className="card p-4 border border-[var(--line)]">
          <div className="text-2xl font-bold text-red-400">{failed}</div>
          <div className="text-xs text-gray-400 mt-1">En échec</div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex gap-2">
        {(['all', 'active', 'inactive', 'failed'] as Filter[]).map(f => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1 rounded text-xs font-medium capitalize transition-colors ${
              filter === f ? 'bg-harmony-500 text-on' : 'bg-[var(--line)] text-gray-300 hover:bg-[var(--ctl)]'
            }`}
          >
            {f === 'all' ? 'Tous' : f}
          </button>
        ))}
      </div>

      {/* Table */}
      <div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--line)] text-xs text-gray-400 uppercase tracking-wide">
                <th className="text-left px-4 py-3">Nom</th>
                <th className="text-left px-4 py-3">Statut</th>
                <th className="text-right px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(svc => (
                <tr key={svc.name} className="border-b border-[var(--line)]/50 hover:bg-white/[0.02] transition-colors">
                  <td className="px-4 py-3 font-mono text-xs text-white">{svc.name}</td>
                  <td className="px-4 py-3"><StatusBadge status={svc.status} /></td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1 justify-end">
                      {(['start', 'stop', 'restart'] as const).map(action => {
                        const key = `${svc.name}-${action}`
                        const isLoading = actioning === key
                        const Icon = action === 'start' ? Play : action === 'stop' ? Square : RotateCw
                        return (
                          <button
                            key={action}
                            onClick={() => runAction(svc.name, action)}
                            disabled={!!actioning}
                            title={action}
                            className={`w-7 h-7 rounded flex items-center justify-center transition-colors disabled:opacity-40 ${
                              action === 'stop'
                                ? 'bg-red-900/40 hover:bg-red-800/60 text-red-300'
                                : action === 'start'
                                ? 'bg-green-900/40 hover:bg-green-800/60 text-green-300'
                                : 'bg-[var(--line)] hover:bg-[var(--ctl)] text-gray-300'
                            }`}
                          >
                            {isLoading
                              ? <Loader2 size={12} className="animate-spin" />
                              : <Icon size={12} />
                            }
                          </button>
                        )
                      })}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filtered.length === 0 && !error && !loading && (
          <div className="text-center py-10 text-gray-500 text-sm">Aucun service pour ce filtre.</div>
        )}
      </div>
    </div>
  )
}
