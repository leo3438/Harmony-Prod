import { Server, Box } from 'lucide-react'
import type { Cluster } from '../../api/types'
import { HypervisorBadge } from '../ui/HypervisorBadge'
import clsx from 'clsx'

interface Props {
  cluster: Cluster
  onClick?: () => void
  selected?: boolean
}

const STATUS_DOT: Record<string, string> = {
  connected:    'bg-emerald-400',
  disconnected: 'bg-gray-500',
  error:        'bg-red-400',
}

export function ClusterCard({ cluster, onClick, selected }: Props) {
  return (
    <button
      onClick={onClick}
      className={clsx(
        'card text-left w-full transition-all hover:border-harmony-500/60',
        selected && 'border-harmony-500 ring-1 ring-harmony-500/50'
      )}
    >
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-2">
          <div className={clsx('w-2 h-2 rounded-full', STATUS_DOT[cluster.status] ?? 'bg-gray-500')} />
          <span className="font-semibold text-white text-sm">{cluster.name}</span>
          <HypervisorBadge type={cluster.type} />
        </div>
        <span className="text-xs text-gray-500 font-mono">{cluster.host}</span>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Stat icon={<Server size={13} />} label="Noeuds" value={cluster.node_count ?? '—'} />
        <Stat icon={<Box size={13} />}    label="VMs"    value={cluster.vm_count ?? '—'} />
        <Stat icon={<Box size={13} />}    label="LXC"    value={cluster.ct_count ?? '—'} />
      </div>
    </button>
  )
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center gap-1 text-gray-500">
        {icon}
        <span className="text-xs">{label}</span>
      </div>
      <span className="text-lg font-bold text-white">{value}</span>
    </div>
  )
}
