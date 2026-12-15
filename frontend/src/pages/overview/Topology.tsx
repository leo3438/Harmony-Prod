import { Header } from '../../components/layout/Header'
import { TopologyGraph } from '../../components/topology/TopologyGraph'
import { LoadError } from '../../components/ui/LoadError'
import { useFetch } from '../../hooks/useFetch'
import { useAppStore } from '../../store/appStore'
import type { TopologyData } from '../../api/types'
import { Loader2 } from '../../components/ui/icon'

export default function Topology() {
  const { selectedCluster, clusters } = useAppStore()
  const activeCluster = selectedCluster ?? clusters[0]?.id
  // L'erreur reste sur la page : une notification apparaîtrait deux fois en développement
  // (React lance les effets deux fois) et la page dirait à tort qu'il n'y a rien à montrer.
  const { data: topology, error, loading, reload } =
    useFetch<TopologyData>(activeCluster ? `/clusters/${activeCluster}/topology` : null)

  return (
    <div className="flex flex-col h-full">
      <Header title="Topologie" onRefresh={reload} loading={loading} />

      {topology && (
        <p className="px-4 md:px-6 pt-2 text-sm" style={{ color: 'var(--mut)' }}>
          {topology.counts.nodes} nœud{topology.counts.nodes > 1 ? 's' : ''} · {topology.counts.vms} VM · {topology.counts.cts} conteneur{topology.counts.cts > 1 ? 's' : ''} LXC
        </p>
      )}

      <div className="flex-1 p-4">
        <LoadError message={error} />
        {loading ? (
          <div className="flex items-center justify-center h-full">
            <Loader2 size={32} className="text-proxmox-400 animate-spin" />
          </div>
        ) : error ? null : !activeCluster ? (
          <p className="text-center text-sm text-gray-500 py-12">Aucun cluster ajouté</p>
        ) : !topology ? null : topology.counts.nodes === 0 ? (
          <p className="text-center text-sm text-gray-500 py-12">Aucun nœud dans ce cluster</p>
        ) : (
          <TopologyGraph data={topology} />
        )}
      </div>
    </div>
  )
}
