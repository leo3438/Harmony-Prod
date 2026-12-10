import { useState, useEffect, useCallback, useRef } from 'react'
import {
  Cpu, MemoryStick, Server, RefreshCw, Search,
  Loader2, Skull, X, AlertTriangle
} from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { useClusterNodes } from '../hooks/useClusterNodes'
import api from '../api/client'

// ── Types ─────────────────────────────────────────────────────────────────────

interface Process {
  pid: number
  name: string
  user: string
  cpu: number
  mem: number
  vsz: string
  rss: string
  state: string
  cmd: string
}

// ── Données démo ──────────────────────────────────────────────────────────────

const DEMO_PROCESSES: Process[] = [
  { pid: 1,    name: 'systemd',       user: 'root',     cpu: 0.1,  mem: 0.2,  vsz: '168 MB', rss: '12 MB',  state: 'S', cmd: '/sbin/init' },
  { pid: 524,  name: 'kworker',       user: 'root',     cpu: 0.3,  mem: 0.0,  vsz: '0 B',    rss: '0 B',    state: 'S', cmd: 'kworker/u4:2-events' },
  { pid: 1042, name: 'sshd',          user: 'root',     cpu: 0.0,  mem: 0.1,  vsz: '15 MB',  rss: '4 MB',   state: 'S', cmd: '/usr/sbin/sshd -D' },
  { pid: 2310, name: 'nginx',         user: 'www-data', cpu: 1.2,  mem: 0.9,  vsz: '55 MB',  rss: '18 MB',  state: 'S', cmd: 'nginx: master process' },
  { pid: 3412, name: 'postgres',      user: 'postgres', cpu: 4.5,  mem: 7.1,  vsz: '380 MB', rss: '142 MB', state: 'S', cmd: 'postgres: checkpointer' },
  { pid: 4201, name: 'redis-server',  user: 'redis',    cpu: 0.8,  mem: 0.5,  vsz: '62 MB',  rss: '9 MB',   state: 'S', cmd: '/usr/bin/redis-server *:6379' },
  { pid: 5010, name: 'node',          user: 'deploy',   cpu: 12.4, mem: 4.3,  vsz: '910 MB', rss: '87 MB',  state: 'R', cmd: 'node /app/server.js' },
  { pid: 5501, name: 'python3',       user: 'deploy',   cpu: 8.7,  mem: 2.1,  vsz: '420 MB', rss: '42 MB',  state: 'R', cmd: 'python3 worker.py --daemon' },
  { pid: 6012, name: 'java',          user: 'elastic',  cpu: 18.2, mem: 22.4, vsz: '5.1 GB', rss: '450 MB', state: 'S', cmd: 'java -Xms512m -jar elasticsearch.jar' },
  { pid: 7200, name: 'defunct',       user: 'root',     cpu: 0.0,  mem: 0.0,  vsz: '0 B',    rss: '0 B',    state: 'Z', cmd: '[defunct]' },
  { pid: 7340, name: 'fail2ban',      user: 'root',     cpu: 0.2,  mem: 1.1,  vsz: '75 MB',  rss: '22 MB',  state: 'S', cmd: '/usr/bin/python3 /usr/bin/fail2ban-server' },
  { pid: 8000, name: 'pvestatd',      user: 'root',     cpu: 0.5,  mem: 0.8,  vsz: '65 MB',  rss: '16 MB',  state: 'S', cmd: 'pvestatd' },
]

const NODES = ['pve01', 'pve02']

// ── Helpers ───────────────────────────────────────────────────────────────────

function StateChip({ state }: { state: string }) {
  const map: Record<string, string> = {
    R: 'bg-green-900/50 text-green-300',
    S: 'bg-blue-900/50 text-blue-300',
    Z: 'bg-red-900/50 text-red-300',
  }
  return (
    <span className={`inline-block text-[10px] font-bold px-1.5 py-0.5 rounded font-mono ${map[state] ?? 'bg-gray-700 text-gray-300'}`}>
      {state}
    </span>
  )
}

function CpuBar({ value }: { value: number }) {
  const pct = Math.min(100, value)
  const color = pct > 80 ? 'bg-red-500' : pct > 50 ? 'bg-yellow-500' : 'bg-harmony-500'
  return (
    <div className="flex items-center gap-2">
      <div className="w-16 h-1.5 bg-[#2a2a4a] rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs text-gray-300 w-10 text-right">{value.toFixed(1)}%</span>
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function ProcessMonitor() {
  const { clusters, selectedCluster, addToast } = useAppStore()
  const cluster = selectedCluster ?? clusters[0]?.id ?? 'pve-prod'

  const realNodes = useClusterNodes(cluster)
  const nodes = realNodes.length ? realNodes : NODES
  const [selectedNode, setSelectedNode] = useState<string>('')
  const [processes, setProcesses]       = useState<Process[]>(DEMO_PROCESSES)
  const [loading, setLoading]           = useState(false)
  const [search, setSearch]             = useState('')
  const [sortBy, setSortBy]             = useState<'cpu' | 'mem'>('cpu')
  const [killTarget, setKillTarget]     = useState<number | null>(null)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    if (nodes.length && !nodes.includes(selectedNode)) setSelectedNode(nodes[0])
  }, [nodes, selectedNode])

  const fetchProcesses = useCallback(async () => {
    if (!selectedNode) return
    setLoading(true)
    try {
      const { data } = await api.get<Process[]>(`/processes/${cluster}/${selectedNode}`)
      setProcesses(data)
    } catch {
      setProcesses(DEMO_PROCESSES)
    } finally {
      setLoading(false)
    }
  }, [cluster, selectedNode])

  useEffect(() => {
    fetchProcesses()
    intervalRef.current = setInterval(fetchProcesses, 5000)
    return () => { if (intervalRef.current) clearInterval(intervalRef.current) }
  }, [fetchProcesses])

  async function killProcess(pid: number) {
    try {
      await api.post(`/processes/${cluster}/${selectedNode}/${pid}/kill`)
      addToast(`PID ${pid} tué`, 'success')
      setProcesses(p => p.filter(x => x.pid !== pid))
    } catch {
      addToast(`Erreur lors du kill du PID ${pid}`, 'error')
    } finally {
      setKillTarget(null)
    }
  }

  const filtered = processes
    .filter(p => {
      if (!search) return true
      const q = search.toLowerCase()
      return p.name.includes(q) || p.user.includes(q) || p.cmd.toLowerCase().includes(q)
    })
    .sort((a, b) => b[sortBy] - a[sortBy])

  const top3 = [...processes].sort((a, b) => b.cpu - a.cpu).slice(0, 3)

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-harmony-500/20 flex items-center justify-center">
            <Cpu size={18} className="text-harmony-400" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Process Monitor</h1>
            <p className="text-xs text-gray-400">Actualisation auto toutes les 5s · {cluster} · {selectedNode}</p>
          </div>
        </div>
        <button onClick={fetchProcesses} className="btn-primary flex items-center gap-2" disabled={loading}>
          {loading ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
          Rafraîchir
        </button>
      </div>

      {/* Node selector */}
      <div className="flex gap-2">
        {nodes.map(n => (
          <button
            key={n}
            onClick={() => setSelectedNode(n)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5 ${
              selectedNode === n ? 'bg-harmony-500 text-white' : 'bg-[#2a2a4a] text-gray-300 hover:bg-[#3a3a5a]'
            }`}
          >
            <Server size={13} />{n}
          </button>
        ))}
      </div>

      {/* Top 3 CPU */}
      <div className="grid grid-cols-3 gap-4">
        {top3.map((p, i) => (
          <div key={p.pid} className="card p-4 border border-[#2a2a4a]">
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs text-gray-400">#{i + 1} CPU</span>
              <span className="text-xs font-bold text-harmony-400">{p.cpu.toFixed(1)}%</span>
            </div>
            <div className="font-medium text-white text-sm truncate">{p.name}</div>
            <div className="text-xs text-gray-500 font-mono">PID {p.pid}</div>
          </div>
        ))}
      </div>

      {/* Search + Sort */}
      <div className="flex gap-3">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Rechercher par nom, user, commande…"
            className="w-full bg-[#0f0f1a] border border-[#2a2a4a] rounded-lg pl-9 pr-3 py-2 text-sm text-white placeholder:text-gray-500 focus:outline-none focus:border-harmony-500"
          />
        </div>
        <div className="flex gap-1">
          {(['cpu', 'mem'] as const).map(s => (
            <button
              key={s}
              onClick={() => setSortBy(s)}
              className={`px-3 py-2 rounded-lg text-xs font-medium uppercase transition-colors ${
                sortBy === s ? 'bg-harmony-500 text-white' : 'bg-[#2a2a4a] text-gray-300 hover:bg-[#3a3a5a]'
              }`}
            >
              {s === 'cpu' ? <Cpu size={13} /> : <MemoryStick size={13} />}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="card border border-[#2a2a4a] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#2a2a4a] text-xs text-gray-400 uppercase tracking-wide">
                <th className="text-left px-4 py-3">PID</th>
                <th className="text-left px-4 py-3">Nom</th>
                <th className="text-left px-4 py-3">User</th>
                <th className="text-left px-4 py-3">CPU%</th>
                <th className="text-left px-4 py-3">MEM%</th>
                <th className="text-left px-4 py-3">État</th>
                <th className="text-left px-4 py-3">Commande</th>
                <th className="text-right px-4 py-3">Kill</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(p => (
                <tr key={p.pid} className="border-b border-[#2a2a4a]/50 hover:bg-white/[0.02] transition-colors">
                  <td className="px-4 py-2.5 font-mono text-xs text-gray-400">{p.pid}</td>
                  <td className="px-4 py-2.5 font-medium text-white text-xs">{p.name}</td>
                  <td className="px-4 py-2.5 text-gray-300 text-xs">{p.user}</td>
                  <td className="px-4 py-2.5"><CpuBar value={p.cpu} /></td>
                  <td className="px-4 py-2.5 text-xs text-gray-300">{p.mem.toFixed(1)}%</td>
                  <td className="px-4 py-2.5"><StateChip state={p.state} /></td>
                  <td className="px-4 py-2.5 font-mono text-xs text-gray-400 max-w-[220px] truncate" title={p.cmd}>{p.cmd}</td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      onClick={() => setKillTarget(p.pid)}
                      className="w-7 h-7 rounded bg-red-900/40 hover:bg-red-800/60 text-red-300 flex items-center justify-center transition-colors ml-auto"
                      title={`Kill PID ${p.pid}`}
                    >
                      <Skull size={12} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filtered.length === 0 && (
          <div className="text-center py-10 text-gray-500 text-sm">Aucun processus trouvé.</div>
        )}
      </div>

      {/* Kill confirm modal */}
      {killTarget !== null && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-[#16162a] border border-[#2a2a4a] rounded-xl p-6 w-80 shadow-2xl">
            <div className="flex items-center gap-3 mb-4">
              <AlertTriangle size={20} className="text-red-400" />
              <h2 className="text-base font-bold text-white">Confirmer le kill</h2>
            </div>
            <p className="text-sm text-gray-300 mb-6">
              Êtes-vous sûr de vouloir tuer le processus <span className="font-mono text-white">PID {killTarget}</span> ?
            </p>
            <div className="flex gap-3 justify-end">
              <button onClick={() => setKillTarget(null)} className="px-4 py-2 rounded-lg bg-[#2a2a4a] text-gray-300 text-sm hover:bg-[#3a3a5a] transition-colors flex items-center gap-1">
                <X size={14} />Annuler
              </button>
              <button onClick={() => killProcess(killTarget)} className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-sm transition-colors flex items-center gap-1">
                <Skull size={14} />Kill
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
