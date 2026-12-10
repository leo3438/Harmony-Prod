import { useState, useEffect } from 'react'
import { Database } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { getCephStatus, listCephPools, listCephOsds } from '../api/ceph'
import type { CephStatus, CephPool, CephOsd } from '../api/ceph'
import { fmtBytes } from '../utils/format'

// ── Demo data ────────────────────────────────────────────────────────────────

const DEMO_STATUS: CephStatus = {
  health: { status: 'HEALTH_OK', checks: {} },
  pgmap: {
    pgs_by_state: [
      { state_name: 'active+clean', count: 256 },
      { state_name: 'active+degraded', count: 2 },
    ],
    num_pgs: 258,
    num_objects: 14523,
    data_bytes: 52_000_000_000,
    bytes_used: 180_000_000_000,
    bytes_avail: 820_000_000_000,
    bytes_total: 1_000_000_000_000,
  },
  osdmap: { num_osds: 6, num_up_osds: 6, num_in_osds: 6 },
}

const DEMO_POOLS: CephPool[] = [
  { pool: 'rbd',       size: 3, pg_num: 128, used: 80_000_000_000,  available: 320_000_000_000 },
  { pool: 'cephfs',    size: 2, pg_num: 64,  used: 40_000_000_000,  available: 160_000_000_000 },
  { pool: '.mgr',      size: 1, pg_num: 1,   used: 500_000,         available: 500_000_000 },
  { pool: 'vm-images', size: 3, pg_num: 64,  used: 60_000_000_000,  available: 240_000_000_000 },
]

const DEMO_OSDS: CephOsd[] = [
  { id: 0, name: 'osd.0', status: 'up',   host: 'pve01', weight: 1.0,  utilization: 42 },
  { id: 1, name: 'osd.1', status: 'up',   host: 'pve01', weight: 1.0,  utilization: 38 },
  { id: 2, name: 'osd.2', status: 'up',   host: 'pve02', weight: 1.0,  utilization: 55 },
  { id: 3, name: 'osd.3', status: 'up',   host: 'pve02', weight: 1.0,  utilization: 47 },
  { id: 4, name: 'osd.4', status: 'up',   host: 'pve03', weight: 0.5,  utilization: 20 },
  { id: 5, name: 'osd.5', status: 'down', host: 'pve03', weight: 0.5,  utilization: 0  },
]

// ── Helpers ──────────────────────────────────────────────────────────────────

function HealthBadge({ status }: { status: string }) {
  const cfg: Record<string, { cls: string; label: string }> = {
    HEALTH_OK:   { cls: 'bg-emerald-900/50 text-emerald-400 border border-emerald-700/50', label: 'HEALTH_OK' },
    HEALTH_WARN: { cls: 'bg-yellow-900/50 text-yellow-400 border border-yellow-700/50',   label: 'HEALTH_WARN' },
    HEALTH_ERR:  { cls: 'bg-red-900/50 text-red-400 border border-red-700/50',             label: 'HEALTH_ERR' },
  }
  const c = cfg[status] ?? cfg['HEALTH_WARN']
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
  const [clusterId, setClusterId] = useState(clusters[0]?.id ?? '')
  const [node, setNode]           = useState('pve01')

  const [status, setStatus]   = useState<CephStatus>(DEMO_STATUS)
  const [pools, setPools]     = useState<CephPool[]>(DEMO_POOLS)
  const [osds, setOsds]       = useState<CephOsd[]>(DEMO_OSDS)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!clusterId) return
    setLoading(true)
    Promise.all([
      getCephStatus(clusterId, node).catch(() => DEMO_STATUS),
      listCephPools(clusterId, node).catch(() => DEMO_POOLS),
      listCephOsds(clusterId, node).catch(() => DEMO_OSDS),
    ]).then(([s, p, o]) => { setStatus(s); setPools(p); setOsds(o) })
      .finally(() => setLoading(false))
  }, [clusterId, node])

  const pgsActive   = status.pgmap.pgs_by_state.find(s => s.state_name.includes('active+clean'))?.count ?? 0
  const pgsDegraded = status.pgmap.pgs_by_state.find(s => s.state_name.includes('degraded'))?.count ?? 0
  const osdsDown    = status.osdmap.num_osds - status.osdmap.num_up_osds

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <div className="flex items-center gap-3">
          <Database size={20} className="text-harmony-400" />
          <h1 className="text-lg font-semibold text-white">Ceph Manager</h1>
          {!loading && <HealthBadge status={status.health.status} />}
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
            {['pve01','pve02','pve03'].map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-6">
        {/* Stats cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[
            { label: 'PGs actifs',     value: pgsActive,                      sub: `/ ${status.pgmap.num_pgs} total` },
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
                  <th className="pb-2 font-medium text-right">Disponible</th>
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
                      <UsageBar used={p.used} total={p.used + p.available} color="#6366f1" />
                    </td>
                    <td className="py-2 text-gray-400 text-right">{fmtBytes(p.available)}</td>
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
                      <UsageBar used={o.utilization} total={100} color={o.utilization > 80 ? '#f87171' : '#6366f1'} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  )
}
