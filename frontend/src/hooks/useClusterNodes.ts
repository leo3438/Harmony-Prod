import { useState, useEffect } from 'react'
import api from '../api/client'

interface NodeRow { node: string; status?: string }

/**
 * Récupère les noms des nœuds RÉELS d'un cluster (online en priorité).
 */
export function useClusterNodes(clusterId?: string): string[] {
  const [nodes, setNodes] = useState<string[]>([])

  useEffect(() => {
    if (!clusterId) { setNodes([]); return }
    let alive = true
    api.get(`/clusters/${clusterId}/nodes`)
      .then(r => {
        const raw: NodeRow[] = (r.data?.data ?? r.data ?? []) as NodeRow[]
        if (!alive) return
        const online = raw.filter(n => n.status === 'online').map(n => n.node).filter(Boolean)
        const all = raw.map(n => n.node).filter(Boolean)
        setNodes(online.length ? online : all)
      })
      .catch(() => { if (alive) setNodes([]) })
    return () => { alive = false }
  }, [clusterId])

  return nodes
}
