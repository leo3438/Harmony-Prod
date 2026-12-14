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
  cluster:  'var(--acc)',
  node:     'var(--acc)',
  bridge:   'var(--acc)',
  bond:     'var(--acc)',
  sdn_vnet: 'var(--acc)',
  vm:       'var(--ok)',
  ct:       'var(--acc)',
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
      style: { stroke: 'var(--line)', strokeWidth: 1 },
      animated: l.kind === 'attached',
    })), [data.links])

  const [nodes, , onNodesChange] = useNodesState(initialNodes)
  const [edges, , onEdgesChange] = useEdgesState(initialEdges)

  return (
    <div className="w-full h-full rounded-xl overflow-hidden" style={{ border: '1px solid var(--line)' }}>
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
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="var(--hov)" />
        <Controls className="!border-[var(--line)]" style={{ backgroundColor: 'var(--surf)' }} />
        <MiniMap
          nodeColor={n => MINIMAP_COLOR[(n.data as { kind: string }).kind] ?? 'var(--mut)'}
          style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}
          maskColor="rgba(0,0,0,0.6)"
        />
      </ReactFlow>
    </div>
  )
}
