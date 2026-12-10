import { useState, useEffect } from 'react'
import { Header } from '../components/layout/Header'
import { useAppStore } from '../store/appStore'
import { Cpu, MemoryStick, HardDrive, Network, Activity, Server } from 'lucide-react'
import api from '../api/client'
import clsx from 'clsx'

interface NodeStatus {
  cpu: number
  memory: { total: number; used: number; free: number }
  uptime: number
  loadavg: number[]
  cpuinfo: { model?: string; cpus?: number; cores?: number; sockets?: number }
  kversion: string
}

interface DiskInfo {
  devpath: string
  size: number
  used: number
  health: string
  model: string
  serial: string
}

interface NetIface {
  iface: string
  address: string
  netmask: string
  gateway: string
  type: string
  active: boolean
}

interface NodeHealthData {
  node: string
  status: NodeStatus
  disks: DiskInfo[]
  network: NetIface[]
}

const DEMO_NODES = ['pve01', 'pve02', 'pve03']

function fmtUptime(secs: number): string {
  const d = Math.floor(secs / 86400)
  const h = Math.floor((secs % 86400) / 3600)
  if (d > 0) return `${d}j ${h}h`
  return `${h}h`
}

function fmtBytes(b: number): string {
  if (b >= 1e9) return `${(b / 1e9).toFixed(1)} GB`
  if (b >= 1e6) return `${(b / 1e6).toFixed(1)} MB`
  return `${b} B`
}

function ProgressBar({ value, max, color = '#6366f1' }: { value: number; max: number; color?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0
  return (
    <div className="h-2 rounded-full bg-gray-800 overflow-hidden">
      <div
        className="h-full rounded-full transition-all"
        style={{ width: `${pct}%`, backgroundColor: color }}
      />
    </div>
  )
}

export default function NodeHealth() {
  const clusters = useAppStore(s => s.clusters)
  const [selectedCluster, setSelectedCluster] = useState(clusters[0]?.id ?? '')
  const [selectedNode, setSelectedNode] = useState('pve01')
  const [data, setData] = useState<NodeHealthData | null>(null)
  const [loading, setLoading] = useState(false)

  const loadHealth = async () => {
    if (!selectedCluster || !selectedNode) return
    setLoading(true)
    try {
      const resp = await api.get<NodeHealthData>(`/clusters/${selectedCluster}/nodes/${selectedNode}/health`)
      setData(resp.data)
    } catch {
      // Demo fallback
      setData({
        node: selectedNode,
        status: {
          cpu: 0.25,
          memory: { total: 32e9, used: 12e9, free: 20e9 },
          uptime: 86400 * 14,
          loadavg: [0.42, 0.38, 0.35],
          cpuinfo: { model: 'Intel Xeon E5-2620 v4', cpus: 16, cores: 8, sockets: 2 },
          kversion: '5.15.107-2-pve',
        },
        disks: [
          { devpath: '/dev/sda', size: 480e9, used: 120e9, health: 'PASSED', model: 'Samsung SSD 860', serial: 'S3E1234' },
          { devpath: '/dev/sdb', size: 2000e9, used: 800e9, health: 'PASSED', model: 'WDC WD2003FZEX', serial: 'WD-123456' },
        ],
        network: [
          { iface: 'vmbr0', address: '192.168.1.10', netmask: '255.255.255.0', gateway: '192.168.1.1', type: 'bridge', active: true },
          { iface: 'eth0',  address: '192.168.1.10', netmask: '255.255.255.0', gateway: '',            type: 'eth',    active: true },
          { iface: 'lo',    address: '127.0.0.1',    netmask: '255.0.0.0',     gateway: '',            type: 'loopback', active: true },
        ],
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadHealth() }, [selectedCluster, selectedNode])

  const cpuPct = data ? data.status.cpu * 100 : 0
  const memPct = data?.status.memory ? (data.status.memory.used / data.status.memory.total) * 100 : 0

  return (
    <div className="flex flex-col h-full">
      <Header title="Santé des noeuds" onRefresh={loadHealth} loading={loading} />
      <div className="flex-1 overflow-auto p-6 space-y-6">

        {/* Selectors */}
        <div className="flex gap-3 flex-wrap">
          <select
            value={selectedCluster}
            onChange={e => setSelectedCluster(e.target.value)}
            className="px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
            style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}
          >
            {clusters.map(c => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <select
            value={selectedNode}
            onChange={e => setSelectedNode(e.target.value)}
            className="px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
            style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}
          >
            {DEMO_NODES.map(n => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </div>

        {data && (
          <>
            {/* CPU & RAM */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                <div className="flex items-center gap-2">
                  <Cpu size={16} className="text-harmony-400" />
                  <h2 className="text-sm font-semibold text-white">CPU</h2>
                </div>
                <div className="space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-400">Utilisation</span>
                    <span className="text-white font-mono">{cpuPct.toFixed(1)}%</span>
                  </div>
                  <ProgressBar value={cpuPct} max={100} color="#818cf8" />
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg px-3 py-2" style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}>
                    <p className="text-gray-500 mb-0.5">Modèle</p>
                    <p className="text-gray-300 truncate">{data.status.cpuinfo?.model ?? '—'}</p>
                  </div>
                  <div className="rounded-lg px-3 py-2" style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}>
                    <p className="text-gray-500 mb-0.5">CPUs / Cores</p>
                    <p className="text-gray-300">{data.status.cpuinfo?.cpus ?? '—'} / {data.status.cpuinfo?.cores ?? '—'}</p>
                  </div>
                  <div className="rounded-lg px-3 py-2" style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}>
                    <p className="text-gray-500 mb-0.5">Load avg</p>
                    <p className="text-gray-300 font-mono">{(data.status.loadavg ?? [0,0,0]).map(v => v.toFixed(2)).join(' ')}</p>
                  </div>
                  <div className="rounded-lg px-3 py-2" style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}>
                    <p className="text-gray-500 mb-0.5">Kernel</p>
                    <p className="text-gray-300 truncate">{data.status.kversion || '—'}</p>
                  </div>
                </div>
              </div>

              <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                <div className="flex items-center gap-2">
                  <MemoryStick size={16} className="text-blue-400" />
                  <h2 className="text-sm font-semibold text-white">RAM</h2>
                </div>
                <div className="space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-400">Utilisée</span>
                    <span className="text-white font-mono">
                      {fmtBytes(data.status.memory?.used ?? 0)} / {fmtBytes(data.status.memory?.total ?? 0)}
                    </span>
                  </div>
                  <ProgressBar value={memPct} max={100} color="#3b82f6" />
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg px-3 py-2" style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}>
                    <p className="text-gray-500 mb-0.5">Totale</p>
                    <p className="text-gray-300">{fmtBytes(data.status.memory?.total ?? 0)}</p>
                  </div>
                  <div className="rounded-lg px-3 py-2" style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}>
                    <p className="text-gray-500 mb-0.5">Libre</p>
                    <p className="text-gray-300">{fmtBytes(data.status.memory?.free ?? 0)}</p>
                  </div>
                  <div className="rounded-lg px-3 py-2" style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}>
                    <p className="text-gray-500 mb-0.5">Uptime</p>
                    <p className="text-gray-300">{fmtUptime(data.status.uptime ?? 0)}</p>
                  </div>
                  <div className="rounded-lg px-3 py-2" style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}>
                    <p className="text-gray-500 mb-0.5">Utilisation</p>
                    <p className="text-gray-300">{memPct.toFixed(1)}%</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Disques */}
            <section>
              <div className="flex items-center gap-2 mb-3">
                <HardDrive size={15} className="text-pink-400" />
                <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Disques</h2>
              </div>
              <div className="space-y-3">
                {data.disks.map(disk => {
                  const diskPct = disk.size > 0 ? (disk.used / disk.size) * 100 : 0
                  return (
                    <div key={disk.devpath} className="rounded-xl p-4 space-y-3"
                      style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-mono text-white">{disk.devpath}</span>
                        <span className={clsx(
                          'text-xs px-2 py-0.5 rounded-full font-medium',
                          disk.health === 'PASSED' ? 'bg-emerald-900/50 text-emerald-400' : 'bg-red-900/50 text-red-400'
                        )}>
                          {disk.health}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-xs">
                          <span className="text-gray-400">Espace utilisé</span>
                          <span className="text-gray-200">{fmtBytes(disk.used)} / {fmtBytes(disk.size)}</span>
                        </div>
                        <ProgressBar value={diskPct} max={100} color="#f472b6" />
                      </div>
                      <div className="flex gap-4 text-xs text-gray-500">
                        <span>{disk.model}</span>
                        <span className="font-mono">{disk.serial}</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>

            {/* Réseau */}
            <section>
              <div className="flex items-center gap-2 mb-3">
                <Network size={15} className="text-cyan-400" />
                <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Interfaces réseau</h2>
              </div>
              <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #2a2a4a' }}>
                <table className="w-full text-sm">
                  <thead>
                    <tr style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
                      {['Interface', 'Type', 'Adresse IP', 'Masque', 'Passerelle', 'État'].map(h => (
                        <th key={h} className="text-left px-4 py-2 text-xs font-semibold text-gray-500">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.network.map(iface => (
                      <tr key={iface.iface} className="hover:bg-white/5 transition-colors"
                        style={{ borderBottom: '1px solid rgba(42,42,74,0.4)' }}>
                        <td className="px-4 py-2.5 font-mono text-harmony-300">{iface.iface}</td>
                        <td className="px-4 py-2.5 text-gray-400">{iface.type}</td>
                        <td className="px-4 py-2.5 font-mono text-gray-200">{iface.address || '—'}</td>
                        <td className="px-4 py-2.5 font-mono text-gray-400">{iface.netmask || '—'}</td>
                        <td className="px-4 py-2.5 font-mono text-gray-400">{iface.gateway || '—'}</td>
                        <td className="px-4 py-2.5">
                          <span className={clsx(
                            'text-xs px-1.5 py-0.5 rounded-full',
                            iface.active ? 'bg-emerald-900/50 text-emerald-400' : 'bg-gray-900/50 text-gray-500'
                          )}>
                            {iface.active ? 'UP' : 'DOWN'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  )
}
