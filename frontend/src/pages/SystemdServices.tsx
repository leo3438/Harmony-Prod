import { useState, useEffect, useCallback } from 'react'
import {
  Activity, Play, Square, RotateCw, Server, CheckCircle2,
  XCircle, AlertCircle, Loader2, RefreshCw
} from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { useClusterNodes } from '../hooks/useClusterNodes'
import api from '../api/client'

// ── Types ─────────────────────────────────────────────────────────────────────

interface ServiceEntry {
  name: string
  status: 'active' | 'inactive' | 'failed'
  enabled: boolean
  pid: number | null
  memory: string
  uptime: string
}

type Filter = 'all' | 'active' | 'inactive' | 'failed'

// ── Données démo ──────────────────────────────────────────────────────────────

const DEMO_SERVICES: ServiceEntry[] = [
  { name: 'ssh.service',            status: 'active',   enabled: true,  pid: 1042,  memory: '4.2 MB',  uptime: '12j 4h' },
  { name: 'nginx.service',          status: 'active',   enabled: true,  pid: 2310,  memory: '18.7 MB', uptime: '5j 22h' },
  { name: 'postgresql.service',     status: 'active',   enabled: true,  pid: 3412,  memory: '142 MB',  uptime: '12j 4h' },
  { name: 'redis.service',          status: 'active',   enabled: true,  pid: 4201,  memory: '9.1 MB',  uptime: '12j 4h' },
  { name: 'cron.service',           status: 'active',   enabled: true,  pid: 1204,  memory: '1.8 MB',  uptime: '12j 4h' },
  { name: 'fail2ban.service',       status: 'active',   enabled: true,  pid: 2988,  memory: '22.4 MB', uptime: '12j 3h' },
  { name: 'docker.service',         status: 'inactive', enabled: false, pid: null,  memory: '—',       uptime: '—'      },
  { name: 'ufw.service',            status: 'inactive', enabled: true,  pid: null,  memory: '—',       uptime: '—'      },
  { name: 'pve-ha-lrm.service',     status: 'failed',   enabled: true,  pid: null,  memory: '—',       uptime: '—'      },
  { name: 'smartmontools.service',  status: 'failed',   enabled: true,  pid: null,  memory: '—',       uptime: '—'      },
]

// ── Helpers ───────────────────────────────────────────────────────────────────

const NODES = ['pve01', 'pve02']

function StatusBadge({ status }: { status: ServiceEntry['status'] }) {
  if (status === 'active')
    return <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded bg-green-900/50 text-green-300"><CheckCircle2 size={11} />active</span>
  if (status === 'failed')
    return <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded bg-red-900/50 text-red-300"><XCircle size={11} />failed</span>
  return <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded bg-gray-700/60 text-gray-400"><AlertCircle size={11} />inactive</span>
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function SystemdServices() {
  const { clusters, selectedCluster, addToast } = useAppStore()
  const cluster = selectedCluster ?? clusters[0]?.id ?? 'pve-prod'

  const realNodes = useClusterNodes(cluster)
  const nodes = realNodes.length ? realNodes : NODES
  const [selectedNode, setSelectedNode] = useState<string>('')
  const [services, setServices]         = useState<ServiceEntry[]>(DEMO_SERVICES)
  const [loading, setLoading]           = useState(false)
  const [filter, setFilter]             = useState<Filter>('all')
  const [actioning, setActioning]       = useState<string | null>(null)

  // Sélectionne le 1er nœud réel dès qu'il est connu
  useEffect(() => {
    if (nodes.length && !nodes.includes(selectedNode)) setSelectedNode(nodes[0])
  }, [nodes, selectedNode])

  const fetchServices = useCallback(async () => {
    if (!selectedNode) return
    setLoading(true)
    try {
      const { data } = await api.get<ServiceEntry[]>(`/systemd/${cluster}/${selectedNode}`)
      setServices(data)
    } catch {
      setServices(DEMO_SERVICES)
    } finally {
      setLoading(false)
    }
  }, [cluster, selectedNode])

  useEffect(() => { fetchServices() }, [fetchServices])

  async function runAction(name: string, action: 'start' | 'stop' | 'restart') {
    setActioning(`${name}-${action}`)
    try {
      await api.post(`/systemd/${cluster}/${selectedNode}/${name}/action`, { action })
      addToast(`${action} → ${name}`, 'success')
      fetchServices()
    } catch {
      addToast(`Erreur lors de ${action} sur ${name}`, 'error')
    } finally {
      setActioning(null)
    }
  }

  const filtered = services.filter(s => filter === 'all' || s.status === filter)
  const active   = services.filter(s => s.status === 'active').length
  const inactive = services.filter(s => s.status === 'inactive').length
  const failed   = services.filter(s => s.status === 'failed').length

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-harmony-500/20 flex items-center justify-center">
            <Activity size={18} className="text-harmony-400" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Services systemd</h1>
            <p className="text-xs text-gray-400">{cluster} · {selectedNode}</p>
          </div>
        </div>
        <button onClick={fetchServices} className="btn-primary flex items-center gap-2" disabled={loading}>
          {loading ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
          Actualiser
        </button>
      </div>

      {/* Node selector */}
      <div className="flex gap-2">
        {nodes.map(n => (
          <button
            key={n}
            onClick={() => setSelectedNode(n)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5 ${
              selectedNode === n
                ? 'bg-harmony-500 text-white'
                : 'bg-[#2a2a4a] text-gray-300 hover:bg-[#3a3a5a]'
            }`}
          >
            <Server size={13} />{n}
          </button>
        ))}
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-3 gap-4">
        <div className="card p-4 border border-[#2a2a4a]">
          <div className="text-2xl font-bold text-green-400">{active}</div>
          <div className="text-xs text-gray-400 mt-1">Services actifs</div>
        </div>
        <div className="card p-4 border border-[#2a2a4a]">
          <div className="text-2xl font-bold text-gray-400">{inactive}</div>
          <div className="text-xs text-gray-400 mt-1">Inactifs</div>
        </div>
        <div className="card p-4 border border-[#2a2a4a]">
          <div className="text-2xl font-bold text-red-400">{failed}</div>
          <div className="text-xs text-gray-400 mt-1">En échec</div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex gap-2">
        {(['all', 'active', 'inactive', 'failed'] as Filter[]).map(f => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1 rounded text-xs font-medium capitalize transition-colors ${
              filter === f ? 'bg-harmony-500 text-white' : 'bg-[#2a2a4a] text-gray-300 hover:bg-[#3a3a5a]'
            }`}
          >
            {f === 'all' ? 'Tous' : f}
          </button>
        ))}
      </div>

      {/* Table */}
      <div className="card border border-[#2a2a4a] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#2a2a4a] text-xs text-gray-400 uppercase tracking-wide">
                <th className="text-left px-4 py-3">Nom</th>
                <th className="text-left px-4 py-3">Statut</th>
                <th className="text-left px-4 py-3">PID</th>
                <th className="text-left px-4 py-3">Mémoire</th>
                <th className="text-left px-4 py-3">Uptime</th>
                <th className="text-right px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(svc => (
                <tr key={svc.name} className="border-b border-[#2a2a4a]/50 hover:bg-white/[0.02] transition-colors">
                  <td className="px-4 py-3 font-mono text-xs text-white">{svc.name}</td>
                  <td className="px-4 py-3"><StatusBadge status={svc.status} /></td>
                  <td className="px-4 py-3 text-gray-300 font-mono text-xs">{svc.pid ?? '—'}</td>
                  <td className="px-4 py-3 text-gray-300 text-xs">{svc.memory}</td>
                  <td className="px-4 py-3 text-gray-300 text-xs">{svc.uptime}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1 justify-end">
                      {(['start', 'stop', 'restart'] as const).map(action => {
                        const key = `${svc.name}-${action}`
                        const isLoading = actioning === key
                        const Icon = action === 'start' ? Play : action === 'stop' ? Square : RotateCw
                        return (
                          <button
                            key={action}
                            onClick={() => runAction(svc.name, action)}
                            disabled={!!actioning}
                            title={action}
                            className={`w-7 h-7 rounded flex items-center justify-center transition-colors disabled:opacity-40 ${
                              action === 'stop'
                                ? 'bg-red-900/40 hover:bg-red-800/60 text-red-300'
                                : action === 'start'
                                ? 'bg-green-900/40 hover:bg-green-800/60 text-green-300'
                                : 'bg-[#2a2a4a] hover:bg-[#3a3a5a] text-gray-300'
                            }`}
                          >
                            {isLoading
                              ? <Loader2 size={12} className="animate-spin" />
                              : <Icon size={12} />
                            }
                          </button>
                        )
                      })}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filtered.length === 0 && (
          <div className="text-center py-10 text-gray-500 text-sm">Aucun service pour ce filtre.</div>
        )}
      </div>
    </div>
  )
}
