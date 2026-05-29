import { useMemo } from 'react'
import {
  ReactFlow, Background, Controls, MiniMap,
  type Node, type Edge, type NodeTypes,
  BackgroundVariant, useNodesState, useEdgesState,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import type { TopologyData, TopoNode } from '../../api/types'
import { TopoNodeComponent } from './CustomNodes'

const nodeTypes: NodeTypes = { topo: TopoNodeComponent }

const MINIMAP_COLOR: Record<string, string> = {
  cluster:  '#6366f1',
  node:     '#3b82f6',
  bridge:   '#06b6d4',
  bond:     '#14b8a6',
  sdn_vnet: '#8b5cf6',
  vm:       '#10b981',
  ct:       '#a855f7',
}

function buildLayout(topoNodes: TopoNode[]): Map<string, { x: number; y: number }> {
  const LEVELS: Record<string, number> = {
    cluster: 0, node: 1, bridge: 2, bond: 2, sdn_vnet: 1, vm: 3, ct: 3,
  }
  const byLevel = new Map<number, string[]>()
  for (const n of topoNodes) {
    const lvl = LEVELS[n.kind] ?? 3
    if (!byLevel.has(lvl)) byLevel.set(lvl, [])
    byLevel.get(lvl)!.push(n.id)
  }

  const positions = new Map<string, { x: number; y: number }>()
  const Y_STEP = 120
  const X_STEP = 160

  for (const [level, ids] of Array.from(byLevel.entries()).sort(([a], [b]) => a - b)) {
    ids.forEach((id, idx) => {
      const x = (idx - (ids.length - 1) / 2) * X_STEP
      positions.set(id, { x, y: level * Y_STEP })
    })
  }
  return positions
}

interface Props {
  data: TopologyData
}

export function TopologyGraph({ data }: Props) {
  const positions = useMemo(() => buildLayout(data.nodes), [data.nodes])

  const initialNodes: Node[] = useMemo(() =>
    data.nodes.map(n => ({
      id: n.id,
      type: 'topo',
      position: positions.get(n.id) ?? { x: 0, y: 0 },
      data: { label: n.label, kind: n.kind, meta: n.meta },
    })), [data.nodes, positions])

  const initialEdges: Edge[] = useMemo(() =>
    data.links.map((l, i) => ({
      id: `e-${i}`,
      source: l.source,
      target: l.target,
      style: { stroke: '#2a2a4a', strokeWidth: 1 },
      animated: l.kind === 'attached',
    })), [data.links])

  const [nodes, , onNodesChange] = useNodesState(initialNodes)
  const [edges, , onEdgesChange] = useEdgesState(initialEdges)

  return (
    <div className="w-full h-full rounded-xl overflow-hidden" style={{ border: '1px solid #2a2a4a' }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={nodeTypes}
        fitView
        minZoom={0.3}
        maxZoom={2}
        attributionPosition="bottom-right"
        colorMode="dark"
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#1a1a2e" />
        <Controls className="!border-[#2a2a4a]" style={{ backgroundColor: '#16162a' }} />
        <MiniMap
          nodeColor={n => MINIMAP_COLOR[(n.data as { kind: string }).kind] ?? '#6b7280'}
          style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}
          maskColor="rgba(0,0,0,0.6)"
        />
      </ReactFlow>
    </div>
  )
}
