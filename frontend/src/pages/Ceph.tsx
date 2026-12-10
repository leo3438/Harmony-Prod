import { useClusterChoice, useNodeOf } from '../hooks/useNodeChoice'
import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useState, useEffect } from 'react'
import { Database } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { getCephStatus, listCephPools, listCephOsds } from '../api/ceph'
import type { CephStatus, CephPool, CephOsd } from '../api/ceph'
import { fmtBytes } from '../utils/format'

// ── Helpers ──────────────────────────────────────────────────────────────────

function HealthBadge({ status }: { status: string }) {
  const cfg: Record<string, { cls: string; label: string }> = {
    HEALTH_OK:   { cls: 'bg-emerald-900/50 text-emerald-400 border border-emerald-700/50', label: 'HEALTH_OK' },
    HEALTH_WARN: { cls: 'bg-yellow-900/50 text-yellow-400 border border-yellow-700/50',   label: 'HEALTH_WARN' },
    HEALTH_ERR:  { cls: 'bg-red-900/50 text-red-400 border border-red-700/50',             label: 'HEALTH_ERR' },
  }
  const c = cfg[status] ?? { cls: 'bg-gray-800 text-gray-400', label: status }
  return <span className={`text-xs font-mono px-2 py-0.5 rounded-md ${c.cls}`}>{c.label}</span>
}

function UsageBar({ used, total, color = '#6366f1' }: { used: number; total: number; color?: string }) {
  const pct = total > 0 ? Math.min(100, (used / total) * 100) : 0
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-1.5 rounded-full bg-gray-700">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: color }} />
      </div>
      <span className="text-xs text-gray-500 w-8 text-right">{pct.toFixed(0)}%</span>
    </div>
  )
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function Ceph() {
  const { clusters } = useAppStore()
  const [clusterId, setClusterId] = useClusterChoice()
  const { nodes, node, setNode, nodesError } = useNodeOf(clusterId)

  const [status, setStatus]   = useState<CephStatus | null>(null)
  const [pools, setPools]     = useState<CephPool[]>([])
  const [osds, setOsds]       = useState<CephOsd[]>([])
  const [error, setError]     = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!clusterId || !node) return
    let alive = true
    setLoading(true)
    Promise.all([
      getCephStatus(clusterId, node),
      listCephPools(clusterId, node),
      listCephOsds(clusterId, node),
    ]).then(([s, p, o]) => { if (alive) { setStatus(s); setPools(p); setOsds(o); setError(null) } })
      .catch(e => { if (alive) { setStatus(null); setPools([]); setOsds([]); setError(errorMessage(e)) } })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [clusterId, node])

  // A placement group state is a combination, such as "active+clean+scrubbing"
  const pgs = (state: string) => (status?.pgmap.pgs_by_state ?? [])
    .filter(s => s.state_name.includes(state)).reduce((sum, s) => sum + s.count, 0)
  const pgsActive   = pgs('active+clean')
  const pgsDegraded = pgs('degraded')
  const osdsDown    = status ? status.osdmap.num_osds - status.osdmap.num_up_osds : 0

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <div className="flex items-center gap-3">
          <Database size={20} className="text-harmony-400" />
          <h1 className="text-lg font-semibold text-white">Ceph Manager</h1>
          {!loading && status && <HealthBadge status={status.health.status} />}
        </div>
        <div className="flex gap-3">
          <select
            value={clusterId}
            onChange={e => setClusterId(e.target.value)}
            className="bg-[#1a1a2e] border border-[#2a2a4a] rounded-lg px-3 py-1.5 text-sm text-gray-200 focus:outline-none focus:border-harmony-500"
          >
            {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select
            value={node}
            onChange={e => setNode(e.target.value)}
            className="bg-[#1a1a2e] border border-[#2a2a4a] rounded-lg px-3 py-1.5 text-sm text-gray-200 focus:outline-none focus:border-harmony-500"
          >
            {nodes.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-6">
        <LoadError message={nodesError ?? error} />
        {status && <>
        {/* Stats cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[
            { label: 'PGs actifs',     value: pgsActive,                      sub: `/ ${status.pgmap.num_pgs ?? 0} total` },
            { label: 'PGs dégradés',   value: pgsDegraded,                     sub: pgsDegraded > 0 ? 'Attention' : 'OK' },
            { label: 'OSDs up',        value: status.osdmap.num_up_osds,       sub: `/ ${status.osdmap.num_osds} total` },
            { label: 'OSDs down',      value: osdsDown,                        sub: osdsDown > 0 ? 'Attention' : 'OK' },
          ].map(c => (
            <div key={c.label} className="card">
              <p className="text-xs text-gray-500">{c.label}</p>
              <p className="text-2xl font-bold text-white mt-1">{c.value}</p>
              <p className="text-xs text-gray-600 mt-0.5">{c.sub}</p>
            </div>
          ))}
        </div>

        {/* Espace disque global */}
        <div className="card">
          <h2 className="text-sm font-semibold text-white mb-3">Espace total du cluster Ceph</h2>
          <div className="space-y-1">
            <div className="flex justify-between text-xs text-gray-400">
              <span>{fmtBytes(status.pgmap.bytes_used)} utilisés</span>
              <span>{fmtBytes(status.pgmap.bytes_total)} total</span>
            </div>
            <UsageBar
              used={status.pgmap.bytes_used}
              total={status.pgmap.bytes_total}
              color={status.pgmap.bytes_used / status.pgmap.bytes_total > 0.8 ? '#f87171' : '#6366f1'}
            />
            <p className="text-xs text-gray-600">{fmtBytes(status.pgmap.bytes_avail)} disponibles</p>
          </div>
        </div>

        {/* Pools */}
        <section>
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Pools</h2>
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500" style={{ borderBottom: '1px solid #2a2a4a' }}>
                  <th className="pb-2 font-medium">Nom</th>
                  <th className="pb-2 font-medium">Réplication</th>
                  <th className="pb-2 font-medium">PGs</th>
                  <th className="pb-2 font-medium w-40">Utilisation</th>
                  <th className="pb-2 font-medium text-right">Utilisé</th>
                </tr>
              </thead>
              <tbody>
                {pools.map(p => (
                  <tr key={p.pool} className="hover:bg-[#1a1a2e]/60 transition-colors"
                      style={{ borderBottom: '1px solid rgba(42,42,74,0.4)' }}>
                    <td className="py-2 font-mono text-harmony-400">{p.pool}</td>
                    <td className="py-2 text-gray-300">{p.size}x</td>
                    <td className="py-2 text-gray-300">{p.pg_num}</td>
                    <td className="py-2 w-40">
                      <UsageBar used={p.used_pct} total={100} color="#6366f1" />
                    </td>
                    <td className="py-2 text-gray-400 text-right">{fmtBytes(p.used)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* OSDs */}
        <section>
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">OSDs</h2>
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500" style={{ borderBottom: '1px solid #2a2a4a' }}>
                  <th className="pb-2 font-medium">ID</th>
                  <th className="pb-2 font-medium">Hôte</th>
                  <th className="pb-2 font-medium">Statut</th>
                  <th className="pb-2 font-medium">Poids</th>
                  <th className="pb-2 font-medium w-32">Utilisation</th>
                </tr>
              </thead>
              <tbody>
                {osds.map(o => (
                  <tr key={o.id} className="hover:bg-[#1a1a2e]/60 transition-colors"
                      style={{ borderBottom: '1px solid rgba(42,42,74,0.4)' }}>
                    <td className="py-2 font-mono text-gray-400">{o.name}</td>
                    <td className="py-2 text-gray-300">{o.host}</td>
                    <td className="py-2">
                      <span className={`text-xs px-2 py-0.5 rounded-full ${
                        o.status === 'up' ? 'bg-emerald-900/50 text-emerald-400' : 'bg-red-900/50 text-red-400'
                      }`}>
                        {o.status}
                      </span>
                    </td>
                    <td className="py-2 text-gray-400 font-mono">{o.weight.toFixed(2)}</td>
                    <td className="py-2 w-32">
                      <UsageBar used={o.used_pct} total={100} color={o.used_pct > 80 ? '#f87171' : '#6366f1'} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        </>}
      </div>
    </div>
  )
}
