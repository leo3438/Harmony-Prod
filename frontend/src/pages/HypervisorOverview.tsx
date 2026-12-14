import { useNavigate } from 'react-router-dom'
import { Plus, Server, Box, Cpu, Wifi, WifiOff } from '../components/ui/icon'
import type { HypervisorType } from '../api/types'
import { HypervisorBadge } from '../components/ui/HypervisorBadge'
import { useAppStore } from '../store/appStore'

interface ClusterInfo {
  id: string
  name: string
  host: string
  type: HypervisorType
  status: 'connected' | 'disconnected' | 'error'
  node_count: number
  vm_count: number
}

const HYPERVISOR_COLORS: Record<HypervisorType, string> = {
  proxmox: 'var(--warn)',
  vmware:  'var(--acc)',
  libvirt: 'var(--ok)',
  xcpng:   'var(--acc)',
  hyperv:  'var(--acc)',
  docker:  'var(--acc)',
  aws:     'var(--warn)',
}

const HYPERVISOR_LABELS: Record<HypervisorType, string> = {
  proxmox: 'Proxmox VE',
  vmware:  'VMware vSphere',
  libvirt: 'KVM / libvirt',
  xcpng:   'XCP-ng',
  hyperv:  'Hyper-V',
  docker:  'Docker',
  aws:     'AWS EC2',
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function HypervisorOverview() {
  const navigate = useNavigate()
  const storeClusters = useAppStore(s => s.clusters)

  const allClusters: ClusterInfo[] = storeClusters.map(sc => ({
    id: sc.id,
    name: sc.name,
    host: sc.host,
    type: sc.type ?? 'proxmox',
    status: sc.status,
    node_count: sc.node_count ?? 0,
    vm_count: sc.vm_count ?? 0,
  }))

  // Group by type
  const grouped = allClusters.reduce<Record<HypervisorType, ClusterInfo[]>>(
    (acc, c) => {
      if (!acc[c.type]) acc[c.type] = []
      acc[c.type].push(c)
      return acc
    },
    {} as Record<HypervisorType, ClusterInfo[]>
  )

  const typeOrder: HypervisorType[] = ['proxmox', 'vmware', 'libvirt', 'xcpng', 'hyperv', 'docker', 'aws']
  const orderedTypes = typeOrder.filter(t => grouped[t]?.length)

  // Global stats
  const totalClusters = allClusters.length
  const totalVms      = allClusters.reduce((s, c) => s + c.vm_count, 0)
  const totalNodes    = allClusters.reduce((s, c) => s + c.node_count, 0)
  const connected     = allClusters.filter(c => c.status === 'connected').length

  return (
    <div className="px-4 pt-5 pb-16 md:px-6 md:pt-8 flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4" style={{ borderBottom: '1px solid var(--line)' }}>
        <h1 className="text-[22px] md:text-[26px] font-semibold flex items-center gap-2" style={{ margin: 0, color: 'var(--ink)' }}>Vue d'ensemble multi-hyperviseur</h1>
        <button
          onClick={() => navigate('/add-cluster')}
          className="btn bp"
        >
          <Plus size={14} /> Ajouter un hyperviseur
        </button>
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-6">

        {/* Global stats */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: 'Hyperviseurs', value: totalClusters, icon: <Server size={16} /> },
            { label: 'Connectés',    value: `${connected}/${totalClusters}`, icon: <Wifi size={16} /> },
            { label: 'Nœuds',        value: totalNodes, icon: <Cpu size={16} /> },
            { label: 'VMs / Containers', value: totalVms, icon: <Box size={16} /> },
          ].map(stat => (
            <div key={stat.label} className="card flex items-center gap-3">
              <span className="text-harmony-400">{stat.icon}</span>
              <div>
                <p className="text-xl font-bold text-white">{stat.value}</p>
                <p className="text-xs text-gray-500">{stat.label}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Grouped by hypervisor type */}
        {orderedTypes.map(type => {
          const clusters = grouped[type]
          const color = HYPERVISOR_COLORS[type]
          const typeVms   = clusters.reduce((s, c) => s + c.vm_count, 0)
          const typeNodes = clusters.reduce((s, c) => s + c.node_count, 0)

          return (
            <section key={type} className="card space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-1 h-5 rounded-full" style={{ backgroundColor: color }} />
                  <h2 className="font-semibold text-white">{HYPERVISOR_LABELS[type]}</h2>
                  <HypervisorBadge type={type} />
                </div>
                <div className="flex items-center gap-4 text-xs text-gray-500">
                  <span>{clusters.length} cluster{clusters.length > 1 ? 's' : ''}</span>
                  {typeNodes > 0 && <span>{typeNodes} nœuds</span>}
                  <span>{typeVms} VMs</span>
                </div>
              </div>

              <div className="space-y-1.5">
                {clusters.map(c => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between rounded-lg px-3 py-2"
                    style={{ backgroundColor: 'var(--hov)', border: '1px solid var(--line)' }}
                  >
                    <div className="flex items-center gap-2.5">
                      {c.status === 'connected' ? (
                        <Wifi size={13} className="text-emerald-400" />
                      ) : (
                        <WifiOff size={13} className="text-red-400" />
                      )}
                      <div>
                        <p className="text-sm font-medium text-white">{c.name}</p>
                        <p className="text-xs text-gray-500 font-mono">{c.host}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-4 text-xs text-gray-400">
                      {c.node_count > 0 && <span>{c.node_count} nœuds</span>}
                      <span>{c.vm_count} VMs</span>
                      <span
                        className={`font-medium ${c.status === 'connected' ? 'text-emerald-400' : c.status === 'error' ? 'text-red-400' : 'text-gray-500'}`}
                      >
                        {c.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )
        })}

      </div>
    </div>
  )
}
