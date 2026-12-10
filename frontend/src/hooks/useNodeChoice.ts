import { useState } from 'react'
import { useAppStore } from '../store/appStore'
import { useFetch } from './useFetch'

interface NodeRow { node: string; status?: string }

/** Cluster picked on a page: the current one until the user picks another. */
export function useClusterChoice() {
  const { clusters, selectedCluster } = useAppStore()
  const [chosen, setCluster] = useState('')
  const cluster = clusters.some(c => c.id === chosen) ? chosen : selectedCluster ?? clusters[0]?.id ?? ''
  return [cluster, setCluster] as const
}

/** One of the real nodes of a cluster, the first one by default. */
export function useNodeOf(cluster: string) {
  const { data, error } = useFetch<NodeRow[] | { data: NodeRow[] }>(cluster ? `/clusters/${cluster}/nodes` : null)
  const rows = (Array.isArray(data) ? data : data?.data ?? []).filter(n => n.node)
  const online = rows.filter(n => n.status === 'online')
  const nodes = (online.length ? online : rows).map(n => n.node)
  const [chosen, setNode] = useState('')
  const node = nodes.includes(chosen) ? chosen : nodes[0] ?? ''
  return { nodes, node, setNode, nodesError: error }
}

/** The current cluster and one of its nodes. */
export function useNodeChoice() {
  const { clusters, selectedCluster } = useAppStore()
  const cluster = selectedCluster ?? clusters[0]?.id ?? ''
  return { cluster, ...useNodeOf(cluster) }
}
