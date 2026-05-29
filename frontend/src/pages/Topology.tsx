import { useEffect, useState } from 'react'
import { Header } from '../components/layout/Header'
import { TopologyGraph } from '../components/topology/TopologyGraph'
import { getTopology } from '../api/clusters'
import { useAppStore } from '../store/appStore'
import type { TopologyData } from '../api/types'
import { Loader2 } from 'lucide-react'

// Données de démo
const DEMO_TOPOLOGY: TopologyData = {
  cluster: { id: 'pve-prod', name: 'Production' },
  nodes: [
    { id: 'cluster:pve-prod', kind: 'cluster', label: 'Production' },
    { id: 'node:pve01', kind: 'node', label: 'pve01', parent_id: 'cluster:pve-prod', meta: { cpu_pct: 12, mem_pct: 45, status: 'online' } },
    { id: 'node:pve02', kind: 'node', label: 'pve02', parent_id: 'cluster:pve-prod', meta: { cpu_pct: 67, mem_pct: 72, status: 'online' } },
    { id: 'node:pve03', kind: 'node', label: 'pve03', parent_id: 'cluster:pve-prod', meta: { cpu_pct: 5,  mem_pct: 20, status: 'online' } },
    { id: 'br:pve01:vmbr0', kind: 'bridge', label: 'vmbr0', parent_id: 'node:pve01', meta: { address: '192.168.1.10/24', type: 'bridge' } },
    { id: 'br:pve02:vmbr0', kind: 'bridge', label: 'vmbr0', parent_id: 'node:pve02', meta: { address: '192.168.1.11/24', type: 'bridge' } },
    { id: 'br:pve03:vmbr0', kind: 'bridge', label: 'vmbr0', parent_id: 'node:pve03', meta: { address: '192.168.1.12/24', type: 'bridge' } },
    { id: 'vm:100', kind: 'vm', label: 'nginx-prod',    parent_id: 'node:pve01', meta: { vmid: 100, status: 'running' } },
    { id: 'vm:101', kind: 'vm', label: 'postgres-db',   parent_id: 'node:pve01', meta: { vmid: 101, status: 'running' } },
    { id: 'vm:102', kind: 'vm', label: 'k8s-master',    parent_id: 'node:pve02', meta: { vmid: 102, status: 'running' } },
    { id: 'vm:103', kind: 'vm', label: 'k8s-worker-01', parent_id: 'node:pve02', meta: { vmid: 103, status: 'running' } },
    { id: 'ct:200', kind: 'ct', label: 'nginx-ct',      parent_id: 'node:pve01', meta: { vmid: 200, status: 'running' } },
    { id: 'ct:201', kind: 'ct', label: 'backup-agent',  parent_id: 'node:pve03', meta: { vmid: 201, status: 'stopped' } },
    { id: 'sdn:vnet-lan', kind: 'sdn_vnet', label: 'vnet-lan', parent_id: 'cluster:pve-prod', meta: { zone: 'simple', tag: 10 } },
  ],
  links: [
    { source: 'cluster:pve-prod', target: 'node:pve01', kind: 'tree' },
    { source: 'cluster:pve-prod', target: 'node:pve02', kind: 'tree' },
    { source: 'cluster:pve-prod', target: 'node:pve03', kind: 'tree' },
    { source: 'cluster:pve-prod', target: 'sdn:vnet-lan', kind: 'sdn' },
    { source: 'node:pve01', target: 'br:pve01:vmbr0', kind: 'has-iface' },
    { source: 'node:pve02', target: 'br:pve02:vmbr0', kind: 'has-iface' },
    { source: 'node:pve03', target: 'br:pve03:vmbr0', kind: 'has-iface' },
    { source: 'vm:100', target: 'br:pve01:vmbr0', kind: 'attached' },
    { source: 'vm:101', target: 'br:pve01:vmbr0', kind: 'attached' },
    { source: 'vm:102', target: 'br:pve02:vmbr0', kind: 'attached' },
    { source: 'vm:103', target: 'br:pve02:vmbr0', kind: 'attached' },
    { source: 'ct:200', target: 'br:pve01:vmbr0', kind: 'attached' },
    { source: 'ct:201', target: 'br:pve03:vmbr0', kind: 'attached' },
  ],
  counts: { nodes: 3, bridges: 3, vms: 4, cts: 2 },
}

export default function Topology() {
  const { selectedCluster, clusters } = useAppStore()
  const [topology, setTopology] = useState<TopologyData>(DEMO_TOPOLOGY)
  const [loading, setLoading] = useState(false)

  const activeCluster = selectedCluster ?? clusters[0]?.id

  const load = async () => {
    if (!activeCluster) return
    setLoading(true)
    try {
      const data = await getTopology(activeCluster)
      setTopology(data)
    } catch {
      setTopology(DEMO_TOPOLOGY)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [activeCluster])

  return (
    <div className="flex flex-col h-full">
      <Header title="Topologie réseau" onRefresh={load} loading={loading} />

      {/* Légende */}
      <div className="flex items-center gap-4 px-6 py-2 border-b border-gray-800 text-xs text-gray-400 flex-wrap">
        {[
          { color: 'bg-proxmox-500', label: 'Cluster' },
          { color: 'bg-blue-500',    label: 'Noeud' },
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
        <span className="ml-auto text-gray-600">
          {topology.counts.nodes} noeuds · {topology.counts.vms} VMs · {topology.counts.cts} LXC
        </span>
      </div>

      <div className="flex-1 p-4">
        {loading ? (
          <div className="flex items-center justify-center h-full">
            <Loader2 size={32} className="text-proxmox-400 animate-spin" />
          </div>
        ) : (
          <TopologyGraph data={topology} />
        )}
      </div>
    </div>
  )
}
