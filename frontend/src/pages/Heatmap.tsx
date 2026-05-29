import { useState, useEffect } from 'react'
import { LayoutGrid, X, Cpu, MemoryStick } from 'lucide-react'
import { useAppStore, DEMO_CLUSTERS } from '../store/appStore'
import { getClusterNodes } from '../api/clusters'
import type { PveNode } from '../api/types'

interface HeatmapNode extends PveNode {
  cluster_id: string
  cluster_name: string
  vm_count: number
}

const DEMO_NODES: HeatmapNode[] = [
  { node: 'pve-01', status: 'online',  cpu: 0.72, maxcpu: 8,  mem: 22 * 1024**3, maxmem: 32 * 1024**3, disk: 0, maxdisk: 0, uptime: 86400 * 12, cluster_id: 'pve-prod',   cluster_name: 'Production',    vm_count: 8  },
  { node: 'pve-02', status: 'online',  cpu: 0.35, maxcpu: 16, mem: 20 * 1024**3, maxmem: 64 * 1024**3, disk: 0, maxdisk: 0, uptime: 86400 * 5,  cluster_id: 'pve-prod',   cluster_name: 'Production',    vm_count: 6  },
  { node: 'pve-03', status: 'online',  cpu: 0.55, maxcpu: 8,  mem: 10 * 1024**3, maxmem: 16 * 1024**3, disk: 0, maxdisk: 0, uptime: 86400 * 8,  cluster_id: 'pve-prod',   cluster_name: 'Production',    vm_count: 4  },
  { node: 'dev-01', status: 'online',  cpu: 0.18, maxcpu: 4,  mem: 4  * 1024**3, maxmem: 8  * 1024**3, disk: 0, maxdisk: 0, uptime: 86400 * 3,  cluster_id: 'pve-dev',    cluster_name: 'Développement', vm_count: 3  },
  { node: 'dev-02', status: 'offline', cpu: 0,    maxcpu: 4,  mem: 0,             maxmem: 8  * 1024**3, disk: 0, maxdisk: 0, uptime: 0,          cluster_id: 'pve-dev',    cluster_name: 'Développement', vm_count: 0  },
  { node: 'bk-01',  status: 'online',  cpu: 0.88, maxcpu: 4,  mem: 3  * 1024**3, maxmem: 4  * 1024**3, disk: 0, maxdisk: 0, uptime: 86400 * 20, cluster_id: 'pve-backup', cluster_name: 'Backup / DR',   vm_count: 2  },
  { node: 'bk-02',  status: 'online',  cpu: 0.28, maxcpu: 4,  mem: 1  * 1024**3, maxmem: 4  * 1024**3, disk: 0, maxdisk: 0, uptime: 86400 * 20, cluster_id: 'pve-backup', cluster_name: 'Backup / DR',   vm_count: 1  },
]

function cpuColor(pct: number, status: string): string {
  if (status === 'offline') return '#374151'
  if (pct < 0.4)  return '#10b981' // vert
  if (pct < 0.7)  return '#f59e0b' // jaune
  return '#ef4444'                  // rouge
}

function fmtMem(bytes: number): string {
  if (bytes >= 1024**3) return `${(bytes / 1024**3).toFixed(1)} GB`
  if (bytes >= 1024**2) return `${(bytes / 1024**2).toFixed(0)} MB`
  return `${bytes} B`
}

export default function Heatmap() {
  const clusters = useAppStore(s => s.clusters)
  const allClusters = clusters.length ? clusters : DEMO_CLUSTERS

  const [nodes,    setNodes]    = useState<HeatmapNode[]>(DEMO_NODES)
  const [selected, setSelected] = useState<HeatmapNode | null>(null)

  useEffect(() => {
    let mounted = true
    const results: HeatmapNode[] = []

    Promise.allSettled(
      allClusters.map(c =>
        getClusterNodes(c.id).then(ns =>
          ns.map(n => ({ ...n, cluster_id: c.id, cluster_name: c.name, vm_count: 0 })),
        ),
      ),
    ).then(settled => {
      for (const r of settled) {
        if (r.status === 'fulfilled') results.push(...r.value)
      }
      if (mounted && results.length) setNodes(results)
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
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-3 px-6 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <LayoutGrid size={20} style={{ color: '#818cf8' }} />
        <h1 className="text-lg font-semibold text-white">Heatmap des nœuds</h1>
        <div className="ml-auto flex items-center gap-3 text-xs text-gray-400">
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm inline-block" style={{ backgroundColor: '#10b981' }} /> &lt; 40%</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm inline-block" style={{ backgroundColor: '#f59e0b' }} /> 40–70%</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm inline-block" style={{ backgroundColor: '#ef4444' }} /> &gt; 70%</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm inline-block" style={{ backgroundColor: '#374151' }} /> hors ligne</span>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        <div className="flex-1 overflow-auto p-6 space-y-8">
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
                        backgroundColor: bg + '22',
                        border: `2px solid ${selected?.node === n.node && selected.cluster_id === cid ? bg : bg + '66'}`,
                      }}
                    >
                      <span className="text-sm font-semibold text-white">{n.node}</span>
                      <span className="text-xs mt-1" style={{ color: bg }}>
                        {n.status === 'offline' ? 'hors ligne' : `CPU ${(cpuPct * 100).toFixed(0)}%`}
                      </span>
                      {n.status === 'online' && (
                        <div className="w-full mt-2">
                          <div className="w-full h-1 rounded-full" style={{ backgroundColor: '#2a2a4a' }}>
                            <div className="h-1 rounded-full transition-all" style={{ width: `${(memPct * 100).toFixed(0)}%`, backgroundColor: '#6366f1' }} />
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
            backgroundColor: '#0d0d18',
            borderLeft: '1px solid #2a2a4a',
          }}>
            <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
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
                  <div className="flex-1 h-2 rounded-full" style={{ backgroundColor: '#2a2a4a' }}>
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
                  <div className="flex-1 h-2 rounded-full" style={{ backgroundColor: '#2a2a4a' }}>
                    <div className="h-2 rounded-full" style={{
                      width: selected.maxmem > 0 ? `${(selected.mem / selected.maxmem * 100).toFixed(0)}%` : '0%',
                      backgroundColor: '#6366f1',
                    }} />
                  </div>
                  <span className="text-sm font-mono text-white">
                    {selected.maxmem > 0 ? `${(selected.mem / selected.maxmem * 100).toFixed(0)}%` : '—'}
                  </span>
                </div>
                <p className="text-xs text-gray-500">
                  {fmtMem(selected.mem)} / {fmtMem(selected.maxmem)}
                </p>
              </div>
              <div className="space-y-2">
                <p className="text-xs text-gray-500 uppercase tracking-wide">VMs actives</p>
                <p className="text-2xl font-bold" style={{ color: '#818cf8' }}>{selected.vm_count}</p>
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
