import { useState, useEffect, useCallback } from 'react'
import { RefreshCw, Server } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { fetchNodes, fetchNodeDetail } from '../api/nodes'
import type { NodeDetail } from '../api/nodes'
import { NodeCard } from '../components/nodes/NodeCard'

// ── Page principale ────────────────────────────────────────────────────────────

export default function Nodes() {
  const clusters   = useAppStore(s => s.clusters)
  const addToast   = useAppStore(s => s.addToast)
  const [clusterId, setClusterId]     = useState(() => clusters[0]?.id ?? '')
  const [nodes,     setNodes]         = useState<{ node: string; status: string }[]>([])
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
    if (!clusterId) { setLoading(false); return }
    setLoading(true)
    try {
      const raw = await fetchNodes(clusterId)
      setNodes(raw)
    } catch {
      setNodes([])
      addToast('Impossible de charger les nœuds', 'error')
    } finally {
      setLoading(false)
      setLastRefresh(new Date())
    }
  }, [clusterId, addToast])

  useEffect(() => { loadNodes() }, [loadNodes])

  // Charger le detail de chaque noeud
  useEffect(() => {
    if (nodes.length === 0 || !clusterId) return
    nodes.forEach(n => {
      setLoadingDetail(d => ({ ...d, [n.node]: true }))
      fetchNodeDetail(clusterId, n.node)
        .then(detail => setDetails(d => ({ ...d, [n.node]: detail })))
        .catch(() => {})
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
