import { useState, useEffect, useCallback } from 'react'
import { RefreshCw, Server } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { fetchNodes, fetchNodeDetail } from '../api/nodes'
import type { NodeDetail } from '../api/nodes'
import { NodeCard } from '../components/nodes/NodeCard'

// ── Demo data ──────────────────────────────────────────────────────────────────

const DEMO_NODES = [
  { node: 'pve-01', status: 'online',  cpu: 0.42, maxcpu: 8,  mem: 14 * 1024**3, maxmem: 32 * 1024**3, uptime: 86400 * 12 },
  { node: 'pve-02', status: 'online',  cpu: 0.18, maxcpu: 16, mem: 8  * 1024**3, maxmem: 64 * 1024**3, uptime: 86400 * 5  },
  { node: 'pve-03', status: 'offline', cpu: 0,    maxcpu: 8,  mem: 0,             maxmem: 16 * 1024**3, uptime: 0          },
]

const DEMO_DETAIL: NodeDetail = {
  status: {
    cpu: 0.42,
    memory: { used: 14 * 1024**3, total: 32 * 1024**3, free: 18 * 1024**3 },
    swap:   { used: 512 * 1024**2, total: 4 * 1024**3, free: 3.5 * 1024**3 },
    loadavg: [1.24, 0.98, 0.85],
    uptime: 86400 * 12,
    pveversion: '8.1.4',
    kversion: '6.5.11-7-pve SMP',
    cpuinfo: { cpus: 8, model: 'Intel Xeon E-2236', mhz: '3400', sockets: 1, cores: 6, threads: 12 },
    rootfs: { used: 8 * 1024**3, free: 22 * 1024**3, total: 30 * 1024**3, avail: 22 * 1024**3 },
  },
  network: [
    { iface: 'vmbr0',  type: 'bridge', address: '192.168.1.10', active: 1, autostart: 1, bridge_ports: 'eno1' },
    { iface: 'vmbr1',  type: 'bridge', address: '10.0.0.1',     active: 1, autostart: 1, bridge_ports: 'eno2' },
    { iface: 'eno1',   type: 'eth',    active: 1, autostart: 1  },
    { iface: 'eno2',   type: 'eth',    active: 1, autostart: 1  },
  ],
  storage: [
    { storage: 'local',      type: 'dir',  content: 'iso,backup,vztmpl', active: 1, used: 48 * 1024**3, total: 120 * 1024**3, avail: 72  * 1024**3 },
    { storage: 'local-lvm',  type: 'lvmthin', content: 'rootdir,images', active: 1, used: 180 * 1024**3, total: 500 * 1024**3, avail: 320 * 1024**3 },
    { storage: 'backup-nfs', type: 'nfs', content: 'backup',             active: 1, used: 300 * 1024**3, total: 1024**4,       avail: 724 * 1024**3 },
  ],
}

// ── Page principale ────────────────────────────────────────────────────────────

export default function Nodes() {
  const clusters   = useAppStore(s => s.clusters)
  const [clusterId, setClusterId]     = useState(() => clusters[0]?.id ?? '')
  const [nodes,     setNodes]         = useState<typeof DEMO_NODES>([])
  const [details,   setDetails]       = useState<Record<string, NodeDetail>>({})
  const [loading,   setLoading]       = useState(true)
  const [loadingDetail, setLoadingDetail] = useState<Record<string, boolean>>({})
  const [lastRefresh, setLastRefresh] = useState<Date>(new Date())

  // Changer de cluster si la liste change
  useEffect(() => {
    if (!clusterId && clusters.length > 0) setClusterId(clusters[0].id)
  }, [clusters])

  // Charger la liste des noeuds du cluster
  const loadNodes = useCallback(async () => {
    if (!clusterId) return
    setLoading(true)
    try {
      const raw = await fetchNodes(clusterId)
      setNodes(raw.length > 0 ? raw : DEMO_NODES)
    } catch {
      setNodes(DEMO_NODES)
    } finally {
      setLoading(false)
      setLastRefresh(new Date())
    }
  }, [clusterId])

  useEffect(() => { loadNodes() }, [loadNodes])

  // Charger le detail de chaque noeud
  useEffect(() => {
    if (nodes.length === 0 || !clusterId) return
    nodes.forEach(n => {
      setLoadingDetail(d => ({ ...d, [n.node]: true }))
      fetchNodeDetail(clusterId, n.node)
        .then(detail => setDetails(d => ({ ...d, [n.node]: detail })))
        .catch(() => setDetails(d => ({ ...d, [n.node]: DEMO_DETAIL })))
        .finally(() => setLoadingDetail(d => ({ ...d, [n.node]: false })))
    })
  }, [nodes, clusterId])

  const handleRefresh = () => {
    setDetails({})
    loadNodes()
  }

  const fmtRefresh = (d: Date) =>
    d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

  const onlineCount  = nodes.filter(n => n.status === 'online').length
  const offlineCount = nodes.filter(n => n.status !== 'online').length

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-white flex items-center gap-2">
            <Server size={20} className="text-harmony-400" />
            Noeuds
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {onlineCount} en ligne
            {offlineCount > 0 && (
              <span className="text-red-400 ml-1">· {offlineCount} hors ligne</span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {/* Selecteur de cluster */}
          {clusters.length > 1 && (
            <select
              value={clusterId}
              onChange={e => setClusterId(e.target.value)}
              className="text-sm text-gray-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-harmony-500"
              style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
            >
              {clusters.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          )}
          <button
            onClick={handleRefresh}
            className="flex items-center gap-1.5 text-xs text-gray-400 hover:text-gray-200 px-3 py-1.5 rounded-lg transition-colors"
            style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
            <span className="hidden sm:inline">
              {fmtRefresh(lastRefresh)}
            </span>
          </button>
        </div>
      </div>

      {/* Tabs clusters (si 1 seul, on affiche juste le nom) */}
      {clusters.length === 1 && (
        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-500">Cluster :</span>
          <span className="text-xs font-medium text-harmony-400">{clusters[0].name}</span>
        </div>
      )}

      {/* Grille noeuds */}
      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="card animate-pulse space-y-3">
              <div className="h-5 rounded w-1/3" style={{ backgroundColor: '#1a1a2e' }} />
              <div className="h-3 rounded" style={{ backgroundColor: '#1a1a2e' }} />
              <div className="h-3 rounded w-2/3" style={{ backgroundColor: '#1a1a2e' }} />
              <div className="h-3 rounded" style={{ backgroundColor: '#1a1a2e' }} />
            </div>
          ))}
        </div>
      ) : nodes.length === 0 ? (
        <div className="card text-center py-12">
          <Server size={32} className="mx-auto text-gray-600 mb-3" />
          <p className="text-gray-500">Aucun noeud trouve pour ce cluster</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
          {nodes.map(n => (
            <NodeCard
              key={n.node}
              node={n.node}
              status={n.status as 'online' | 'offline' | 'unknown'}
              detail={details[n.node] ?? null}
              loading={loadingDetail[n.node] ?? false}
            />
          ))}
        </div>
      )}
    </div>
  )
}
