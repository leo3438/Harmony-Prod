import { useEffect, useState } from 'react'
import { Header } from '../components/layout/Header'
import { TopologyGraph } from '../components/topology/TopologyGraph'
import { getTopology } from '../api/clusters'
import { useAppStore } from '../store/appStore'
import type { TopologyData } from '../api/types'
import { Loader2 } from '../components/ui/icon'

export default function Topology() {
  const { selectedCluster, clusters, addToast } = useAppStore()
  const [topology, setTopology] = useState<TopologyData | null>(null)
  const [loading, setLoading] = useState(false)

  const activeCluster = selectedCluster ?? clusters[0]?.id

  const load = async () => {
    if (!activeCluster) return
    setLoading(true)
    try {
      const data = await getTopology(activeCluster)
      setTopology(data)
    } catch {
      setTopology(null)
      addToast('Impossible de charger la topologie', 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [activeCluster])

  return (
    <div className="flex flex-col h-full">
      <Header title="Topologie réseau" onRefresh={load} loading={loading} />

      {/* Légende */}
      <div className="px-4 md:px-6 pt-4 pb-16 flex items-center gap-4 border-b border-gray-800 text-xs text-gray-400 flex-wrap">
        {[
          { color: 'bg-proxmox-500', label: 'Cluster' },
          { color: 'bg-blue-500',    label: 'Nœud' },
          { color: 'bg-cyan-500',    label: 'Bridge' },
          { color: 'bg-violet-500',  label: 'SDN VNet' },
          { color: 'bg-emerald-500', label: 'VM' },
          { color: 'bg-purple-500',  label: 'LXC' },
        ].map(({ color, label }) => (
          <div key={label} className="flex items-center gap-1.5">
            <span className={`w-2.5 h-2.5 rounded-sm ${color}`} />
            {label}
          </div>
        ))}
        {topology && (
          <span className="ml-auto text-gray-600">
            {topology.counts.nodes} nœuds · {topology.counts.vms} VMs · {topology.counts.cts} LXC
          </span>
        )}
      </div>

      <div className="flex-1 p-4">
        {loading ? (
          <div className="flex items-center justify-center h-full">
            <Loader2 size={32} className="text-proxmox-400 animate-spin" />
          </div>
        ) : !topology ? (
          <p className="text-center text-sm text-gray-500 py-12">Aucune topologie à afficher</p>
        ) : (
          <TopologyGraph data={topology} />
        )}
      </div>
    </div>
  )
}
