import { tint } from '../theme/colors'
import { errorMessage } from '../api/errors'
import { LoadError } from '../components/ui/LoadError'
import { useState, useEffect } from 'react'
import { LayoutGrid, X, Cpu, MemoryStick } from '../components/ui/icon'
import { useAppStore } from '../store/appStore'
import { getClusterNodes } from '../api/clusters'
import type { PveNode } from '../api/types'

interface HeatmapNode extends PveNode {
  cluster_id: string
  cluster_name: string
}

function cpuColor(pct: number, status: string): string {
  if (status === 'offline') return 'var(--ctl)'
  if (pct < 0.4)  return 'var(--ok)' // vert
  if (pct < 0.7)  return 'var(--warn)' // jaune
  return 'var(--err)'                  // rouge
}

function fmtMem(bytes: number): string {
  if (bytes >= 1024**3) return `${(bytes / 1024**3).toFixed(1)} GB`
  if (bytes >= 1024**2) return `${(bytes / 1024**2).toFixed(0)} MB`
  return `${bytes} B`
}

export default function Heatmap() {
  const clusters = useAppStore(s => s.clusters)
  const allClusters = clusters

  const [nodes,    setNodes]    = useState<HeatmapNode[]>([])
  const [selected, setSelected] = useState<HeatmapNode | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let mounted = true
    const results: HeatmapNode[] = []

    Promise.allSettled(
      allClusters.map(c =>
        getClusterNodes(c.id).then(ns =>
          ns.map(n => ({ ...n, cluster_id: c.id, cluster_name: c.name })),
        ),
      ),
    ).then(settled => {
      const failures: string[] = []
      settled.forEach((r, i) => {
        if (r.status === 'fulfilled') results.push(...r.value)
        else failures.push(`${allClusters[i].name} : ${errorMessage(r.reason)}`)
      })
      if (!mounted) return
      setNodes(results)
      setError(failures.join(' ; ') || null)
    })

    return () => { mounted = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Group by cluster
  const byCluster: Record<string, HeatmapNode[]> = {}
  for (const n of nodes) {
    if (!byCluster[n.cluster_id]) byCluster[n.cluster_id] = []
    byCluster[n.cluster_id].push(n)
  }

  return (
    <div className="px-4 pt-5 pb-16 md:px-6 md:pt-8 flex flex-col h-full">
      <div className="flex items-center gap-3 px-6 py-4" style={{ borderBottom: '1px solid var(--line)' }}>
        <LayoutGrid size={20} style={{ color: 'var(--acc)' }} />
        <h1 className="text-[22px] md:text-[26px] font-semibold flex items-center gap-2" style={{ margin: 0, color: 'var(--ink)' }}>Heatmap des nœuds</h1>
        <div className="ml-auto flex items-center gap-3 text-xs text-gray-400">
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm inline-block" style={{ backgroundColor: 'var(--ok)' }} /> &lt; 40%</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm inline-block" style={{ backgroundColor: 'var(--warn)' }} /> 40–70%</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm inline-block" style={{ backgroundColor: 'var(--err)' }} /> &gt; 70%</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm inline-block" style={{ backgroundColor: 'var(--ctl)' }} /> hors ligne</span>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        <div className="flex-1 overflow-auto p-6 space-y-8">
          <LoadError message={error} />
          {Object.entries(byCluster).map(([cid, cnodes]) => (
            <section key={cid}>
              <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wide mb-3">
                {cnodes[0]?.cluster_name ?? cid}
              </h2>
              <div className="flex flex-wrap gap-3">
                {cnodes.map(n => {
                  const cpuPct = n.status === 'online' ? n.cpu : 0
                  const memPct = n.maxmem > 0 ? n.mem / n.maxmem : 0
                  const bg     = cpuColor(cpuPct, n.status)
                  return (
                    <button
                      key={`${cid}-${n.node}`}
                      onClick={() => setSelected(n)}
                      className="relative flex flex-col items-start p-4 rounded-xl w-40 transition-all hover:scale-105"
                      style={{
                        backgroundColor: tint(bg, '22'),
                        border: `2px solid ${selected?.node === n.node && selected.cluster_id === cid ? bg : tint(bg, '66')}`,
                      }}
                    >
                      <span className="text-sm font-semibold text-white">{n.node}</span>
                      <span className="text-xs mt-1" style={{ color: bg }}>
                        {n.status === 'offline' ? 'hors ligne' : `CPU ${(cpuPct * 100).toFixed(0)}%`}
                      </span>
                      {n.status === 'online' && (
                        <div className="w-full mt-2">
                          <div className="w-full h-1 rounded-full" style={{ backgroundColor: 'var(--line)' }}>
                            <div className="h-1 rounded-full transition-all" style={{ width: `${(memPct * 100).toFixed(0)}%`, backgroundColor: 'var(--acc)' }} />
                          </div>
                          <span className="text-xs text-gray-500 mt-0.5 block">RAM {(memPct * 100).toFixed(0)}%</span>
                        </div>
                      )}
                    </button>
                  )
                })}
              </div>
            </section>
          ))}
        </div>

        {/* Detail panel */}
        {selected && (
          <div className="w-72 flex-shrink-0 flex flex-col" style={{
            backgroundColor: 'var(--side)',
            borderLeft: '1px solid var(--line)',
          }}>
            <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--line)' }}>
              <h2 className="font-semibold text-white">{selected.node}</h2>
              <button onClick={() => setSelected(null)} className="text-gray-500 hover:text-gray-300"><X size={16} /></button>
            </div>
            <div className="p-5 space-y-4">
              <div className="space-y-2">
                <p className="text-xs text-gray-500 uppercase tracking-wide">Cluster</p>
                <p className="text-sm text-white">{selected.cluster_name}</p>
              </div>
              <div className="space-y-2">
                <p className="text-xs text-gray-500 uppercase tracking-wide flex items-center gap-1"><Cpu size={12} /> CPU</p>
                <div className="flex items-center gap-3">
                  <div className="flex-1 h-2 rounded-full" style={{ backgroundColor: 'var(--line)' }}>
                    <div className="h-2 rounded-full" style={{
                      width: `${(selected.cpu * 100).toFixed(0)}%`,
                      backgroundColor: cpuColor(selected.cpu, selected.status),
                    }} />
                  </div>
                  <span className="text-sm font-mono text-white">{(selected.cpu * 100).toFixed(0)}%</span>
                </div>
                <p className="text-xs text-gray-500">{selected.maxcpu} cores disponibles</p>
              </div>
              <div className="space-y-2">
                <p className="text-xs text-gray-500 uppercase tracking-wide flex items-center gap-1"><MemoryStick size={12} /> RAM</p>
                <div className="flex items-center gap-3">
                  <div className="flex-1 h-2 rounded-full" style={{ backgroundColor: 'var(--line)' }}>
                    <div className="h-2 rounded-full" style={{
                      width: selected.maxmem > 0 ? `${(selected.mem / selected.maxmem * 100).toFixed(0)}%` : '0%',
                      backgroundColor: 'var(--acc)',
                    }} />
                  </div>
                  <span className="text-sm font-mono text-white">
                    {selected.maxmem > 0 ? `${(selected.mem / selected.maxmem * 100).toFixed(0)}%` : ''}
                  </span>
                </div>
                <p className="text-xs text-gray-500">
                  {fmtMem(selected.mem)} / {fmtMem(selected.maxmem)}
                </p>
              </div>
              <div className="space-y-2">
                <p className="text-xs text-gray-500 uppercase tracking-wide">Statut</p>
                <span className={`text-sm font-semibold ${selected.status === 'online' ? 'text-emerald-400' : 'text-red-400'}`}>
                  {selected.status}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
