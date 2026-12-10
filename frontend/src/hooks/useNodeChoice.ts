import { useState } from 'react'
import { useAppStore } from '../store/appStore'
import { useClusterNodes } from './useClusterNodes'

/** The current cluster and one of its nodes, the first one by default. */
export function useNodeChoice() {
  const { clusters, selectedCluster } = useAppStore()
  const cluster = selectedCluster ?? clusters[0]?.id ?? ''
  const nodes = useClusterNodes(cluster)
  const [chosen, setNode] = useState('')
  const node = nodes.includes(chosen) ? chosen : nodes[0] ?? ''
  return { cluster, nodes, node, setNode }
}
