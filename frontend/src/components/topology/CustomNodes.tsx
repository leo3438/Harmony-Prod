import { Handle, Position, type NodeProps } from '@xyflow/react'
import { Server, Network, Box, Link2 } from 'lucide-react'
import clsx from 'clsx'

type NodeKind = 'cluster' | 'node' | 'bridge' | 'bond' | 'sdn_vnet' | 'vm' | 'ct'

interface TopoNodeData {
  label: string
  kind: NodeKind
  meta?: Record<string, unknown>
  [key: string]: unknown
}

const KIND_CONFIG: Record<NodeKind, { color: string; icon: React.ReactNode; bg: string }> = {
  cluster:  { color: 'text-harmony-400',  bg: 'bg-harmony-900/40 border-harmony-700',    icon: <Server size={14} /> },
  node:     { color: 'text-blue-400',    bg: 'bg-blue-900/30 border-blue-700',         icon: <Server size={14} /> },
  bridge:   { color: 'text-cyan-400',    bg: 'bg-cyan-900/30 border-cyan-700',         icon: <Network size={14} /> },
  bond:     { color: 'text-teal-400',    bg: 'bg-teal-900/30 border-teal-700',         icon: <Link2 size={14} /> },
  sdn_vnet: { color: 'text-violet-400',  bg: 'bg-violet-900/30 border-violet-700',     icon: <Network size={14} /> },
  vm:       { color: 'text-emerald-400', bg: 'bg-emerald-900/20 border-emerald-800',   icon: <Box size={14} /> },
  ct:       { color: 'text-purple-400',  bg: 'bg-purple-900/20 border-purple-800',     icon: <Box size={14} /> },
}

export function TopoNodeComponent({ data }: NodeProps) {
  const nodeData = data as TopoNodeData
  const { kind, label, meta } = nodeData
  const cfg = KIND_CONFIG[kind] ?? KIND_CONFIG.vm
  const status = meta?.status as string | undefined
  const cpu = meta?.cpu_pct as number | undefined
  const mem = meta?.mem_pct as number | undefined

  return (
    <div className={clsx('min-w-[120px] rounded-lg border px-3 py-2 text-xs', cfg.bg)}>
      <Handle type="target" position={Position.Top} className="!bg-gray-600 !border-gray-500 !w-2 !h-2" />
      <div className="flex items-center gap-1.5 mb-1">
        <span className={cfg.color}>{cfg.icon}</span>
        <span className={clsx('font-medium truncate max-w-[90px]', cfg.color)}>{label}</span>
        {status && (
          <span className={clsx('w-1.5 h-1.5 rounded-full ml-auto flex-shrink-0',
            status === 'running' || status === 'online' ? 'bg-emerald-400' : 'bg-gray-500'
          )} />
        )}
      </div>
      {(cpu !== undefined || mem !== undefined) && (
        <div className="flex gap-2 text-gray-400 text-[10px]">
          {cpu !== undefined && <span>CPU {cpu}%</span>}
          {mem !== undefined && <span>MEM {mem}%</span>}
        </div>
      )}
      <Handle type="source" position={Position.Bottom} className="!bg-gray-600 !border-gray-500 !w-2 !h-2" />
    </div>
  )
}
