import { useState, useEffect } from 'react'
import { HardDrive, ChevronDown, ChevronRight } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { listZfsPools } from '../api/zfs'
import type { ZfsPool } from '../api/zfs'
import { fmtBytes } from '../utils/format'

// ── Demo data ────────────────────────────────────────────────────────────────

const DEMO_POOLS: ZfsPool[] = [
  {
    name: 'rpool', status: 'ONLINE', health: 'ONLINE',
    size: 500_000_000_000, alloc: 210_000_000_000, free: 290_000_000_000,
    vdevs: [
      { name: 'mirror-0', type: 'mirror', state: 'ONLINE', disks: ['sda', 'sdb'] },
    ],
  },
  {
    name: 'data', status: 'ONLINE', health: 'ONLINE',
    size: 2_000_000_000_000, alloc: 850_000_000_000, free: 1_150_000_000_000,
    vdevs: [
      { name: 'raidz1-0', type: 'raidz1', state: 'ONLINE', disks: ['sdc', 'sdd', 'sde'] },
    ],
  },
  {
    name: 'backup', status: 'DEGRADED', health: 'DEGRADED',
    size: 4_000_000_000_000, alloc: 1_200_000_000_000, free: 2_800_000_000_000,
    vdevs: [
      { name: 'mirror-0', type: 'mirror', state: 'DEGRADED', disks: ['sdf', 'sdg'] },
    ],
  },
]

// ── Helpers ──────────────────────────────────────────────────────────────────

function HealthBadge({ health }: { health: string }) {
  const cfg: Record<string, string> = {
    ONLINE:   'bg-emerald-900/50 text-emerald-400 border border-emerald-700/50',
    DEGRADED: 'bg-yellow-900/50 text-yellow-400 border border-yellow-700/50',
    FAULTED:  'bg-red-900/50 text-red-400 border border-red-700/50',
    OFFLINE:  'bg-gray-900/50 text-gray-400 border border-gray-700/50',
  }
  return (
    <span className={`text-xs font-mono px-2 py-0.5 rounded-md ${cfg[health] ?? cfg['OFFLINE']}`}>
      {health}
    </span>
  )
}

function UsageBar({ alloc, size }: { alloc: number; size: number }) {
  const pct = size > 0 ? Math.min(100, (alloc / size) * 100) : 0
  const color = pct > 85 ? '#f87171' : pct > 70 ? '#fbbf24' : '#6366f1'
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-1.5 rounded-full bg-gray-700">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: color }} />
      </div>
      <span className="text-xs text-gray-500 w-8 text-right">{pct.toFixed(0)}%</span>
    </div>
  )
}

function PoolCard({ pool }: { pool: ZfsPool }) {
  const [expanded, setExpanded] = useState(false)

  return (
    <div className="card">
      <div className="flex items-start gap-3">
        <HardDrive size={18} className="text-harmony-400 flex-shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-3 mb-2">
            <span className="font-mono font-semibold text-white">{pool.name}</span>
            <HealthBadge health={pool.health} />
          </div>

          <div className="grid grid-cols-3 gap-4 mb-3 text-xs text-gray-400">
            <div>
              <span className="text-gray-600">Taille</span>
              <p className="text-gray-200 font-mono">{fmtBytes(pool.size)}</p>
            </div>
            <div>
              <span className="text-gray-600">Utilisé</span>
              <p className="text-gray-200 font-mono">{fmtBytes(pool.alloc)}</p>
            </div>
            <div>
              <span className="text-gray-600">Libre</span>
              <p className="text-gray-200 font-mono">{fmtBytes(pool.free)}</p>
            </div>
          </div>

          <UsageBar alloc={pool.alloc} size={pool.size} />

          {/* Vdevs */}
          {pool.vdevs && pool.vdevs.length > 0 && (
            <div className="mt-3">
              <button
                onClick={() => setExpanded(v => !v)}
                className="flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-300 transition-colors"
              >
                {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                {pool.vdevs.length} vdev{pool.vdevs.length > 1 ? 's' : ''}
              </button>

              {expanded && (
                <div className="mt-2 space-y-1.5 pl-4">
                  {pool.vdevs.map(v => (
                    <div key={v.name} className="text-xs" style={{ borderLeft: '2px solid #2a2a4a', paddingLeft: '0.75rem' }}>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-gray-300">{v.name}</span>
                        <span className="text-gray-600">({v.type})</span>
                        <span className={`px-1.5 py-0.5 rounded text-xs ${
                          v.state === 'ONLINE' ? 'bg-emerald-900/50 text-emerald-400' : 'bg-yellow-900/50 text-yellow-400'
                        }`}>{v.state}</span>
                      </div>
                      {v.disks && (
                        <div className="flex gap-1.5 mt-1 flex-wrap">
                          {v.disks.map(d => (
                            <span key={d} className="font-mono text-gray-500 bg-[#1a1a2e] px-1.5 py-0.5 rounded">
                              {d}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function ZfsManager() {
  const { clusters } = useAppStore()
  const [clusterId, setClusterId] = useState(clusters[0]?.id ?? '')
  const [node, setNode]           = useState('pve01')
  const [pools, setPools]         = useState<ZfsPool[]>(DEMO_POOLS)
  const [loading, setLoading]     = useState(false)

  useEffect(() => {
    if (!clusterId) return
    setLoading(true)
    listZfsPools(clusterId, node)
      .then(setPools)
      .catch(() => setPools(DEMO_POOLS))
      .finally(() => setLoading(false))
  }, [clusterId, node])

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <div className="flex items-center gap-3">
          <HardDrive size={20} className="text-harmony-400" />
          <h1 className="text-lg font-semibold text-white">ZFS Manager</h1>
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

      <div className="flex-1 overflow-auto p-6">
        {loading ? (
          <div className="animate-pulse space-y-4">
            {[1,2,3].map(i => <div key={i} className="card h-32" style={{ backgroundColor: '#1a1a2e' }} />)}
          </div>
        ) : pools.length === 0 ? (
          <p className="text-center text-gray-500 py-10">Aucun pool ZFS trouvé sur ce nœud</p>
        ) : (
          <div className="space-y-4">
            {pools.map(p => <PoolCard key={p.name} pool={p} />)}
          </div>
        )}
      </div>
    </div>
  )
}
