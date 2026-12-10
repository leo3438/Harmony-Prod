import { useState, useEffect, useRef, useCallback } from 'react'
import { Header } from '../components/layout/Header'
import { useAppStore } from '../store/appStore'
import { Trash2, Play, Pause } from 'lucide-react'
import api from '../api/client'
import clsx from 'clsx'

interface LogEntry {
  t: number
  level: 'INFO' | 'WARN' | 'ERROR'
  msg: string
}

const DEMO_LOGS: LogEntry[] = [
  { t: 0,  level: 'INFO',  msg: 'TASK OK' },
  { t: 1,  level: 'INFO',  msg: 'Starting QEMU VM 100' },
  { t: 2,  level: 'INFO',  msg: 'Booting from disk...' },
  { t: 3,  level: 'INFO',  msg: 'Network interface vmbr0 initialized' },
  { t: 5,  level: 'INFO',  msg: 'Cloud-init: no config found' },
  { t: 7,  level: 'INFO',  msg: 'VM started successfully' },
  { t: 10, level: 'WARN',  msg: 'Memory balloon driver not loaded' },
  { t: 15, level: 'INFO',  msg: 'Kernel: Linux 5.15.107-2-pve' },
  { t: 20, level: 'INFO',  msg: 'All services started' },
  { t: 25, level: 'ERROR', msg: 'Failed to mount /mnt/backup: Connection refused' },
  { t: 30, level: 'INFO',  msg: 'SSH daemon listening on port 22' },
]

const DEMO_NODES = ['pve01', 'pve02', 'pve03']
const LEVEL_COLORS: Record<string, string> = {
  INFO:  'text-green-400',
  WARN:  'text-yellow-400',
  ERROR: 'text-red-400',
}

export default function LogViewer() {
  const clusters = useAppStore(s => s.clusters)
  const [selectedCluster, setSelectedCluster] = useState(clusters[0]?.id ?? '')
  const [selectedNode, setSelectedNode] = useState('pve01')
  const [vmtype, setVmtype] = useState('qemu')
  const [vmid, setVmid] = useState('100')
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [autoScroll, setAutoScroll] = useState(true)
  const [filterLevel, setFilterLevel] = useState<'ALL' | 'INFO' | 'WARN' | 'ERROR'>('ALL')
  const [polling, setPolling] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const fetchLogs = useCallback(async () => {
    setLoading(true)
    try {
      const resp = await api.get<{ logs: LogEntry[]; demo: boolean }>(
        `/clusters/${selectedCluster}/nodes/${selectedNode}/${vmtype}/${vmid}/logs`
      )
      setLogs(resp.data.logs ?? DEMO_LOGS)
    } catch {
      setLogs(DEMO_LOGS)
    } finally {
      setLoading(false)
    }
  }, [selectedCluster, selectedNode, vmtype, vmid])

  useEffect(() => {
    fetchLogs()
  }, [selectedCluster, selectedNode, vmtype, vmid])

  useEffect(() => {
    if (autoScroll) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [logs, autoScroll])

  const startPolling = () => {
    setPolling(true)
    intervalRef.current = setInterval(fetchLogs, 3000)
  }

  const stopPolling = () => {
    setPolling(false)
    if (intervalRef.current) {
      clearInterval(intervalRef.current)
      intervalRef.current = null
    }
  }

  useEffect(() => () => { if (intervalRef.current) clearInterval(intervalRef.current) }, [])

  const filteredLogs = filterLevel === 'ALL' ? logs : logs.filter(l => l.level === filterLevel)

  return (
    <div className="flex flex-col h-full">
      <Header title="Journal live" onRefresh={fetchLogs} loading={loading} />
      <div className="flex-1 overflow-hidden flex flex-col p-6 gap-4">

        {/* Controls */}
        <div className="flex gap-3 flex-wrap items-center">
          <select value={selectedCluster} onChange={e => setSelectedCluster(e.target.value)}
            className="px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
            style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
            {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select value={selectedNode} onChange={e => setSelectedNode(e.target.value)}
            className="px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
            style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
            {DEMO_NODES.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
          <select value={vmtype} onChange={e => setVmtype(e.target.value)}
            className="px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
            style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
            <option value="qemu">QEMU</option>
            <option value="lxc">LXC</option>
          </select>
          <input value={vmid} onChange={e => setVmid(e.target.value)}
            placeholder="VMID" className="px-3 py-2 rounded-lg text-sm text-gray-200 outline-none w-24"
            style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }} />

          {/* Level filter */}
          <div className="flex rounded-lg overflow-hidden ml-2" style={{ border: '1px solid #2a2a4a' }}>
            {(['ALL', 'INFO', 'WARN', 'ERROR'] as const).map(l => (
              <button key={l} onClick={() => setFilterLevel(l)}
                className={clsx('px-3 py-1.5 text-xs transition-colors', filterLevel === l ? 'bg-harmony-500/30 text-harmony-300' : 'text-gray-500 hover:text-gray-300')}
                style={{ backgroundColor: filterLevel === l ? undefined : '#0f0f1a' }}>
                {l}
              </button>
            ))}
          </div>

          <div className="flex gap-2 ml-auto">
            {!polling ? (
              <button onClick={startPolling} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-emerald-400 hover:bg-emerald-900/20 transition-colors" style={{ border: '1px solid rgba(52,211,153,0.3)' }}>
                <Play size={12} /> Polling
              </button>
            ) : (
              <button onClick={stopPolling} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-yellow-400 hover:bg-yellow-900/20 transition-colors" style={{ border: '1px solid rgba(251,191,36,0.3)' }}>
                <Pause size={12} /> Arrêter
              </button>
            )}
            <button onClick={() => setLogs([])} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-red-400 hover:bg-red-900/20 transition-colors" style={{ border: '1px solid rgba(248,113,113,0.2)' }}>
              <Trash2 size={12} /> Clear
            </button>
          </div>
        </div>

        {/* Terminal */}
        <div
          className="flex-1 rounded-xl overflow-auto font-mono text-xs p-4 space-y-0.5"
          style={{ backgroundColor: '#020209', border: '1px solid #2a2a4a', minHeight: 0 }}
        >
          {filteredLogs.length === 0 && (
            <p className="text-gray-600">Aucun log disponible…</p>
          )}
          {filteredLogs.map((log, i) => (
            <div key={i} className="flex gap-3 hover:bg-white/5 px-1 py-0.5 rounded">
              <span className="text-gray-600 flex-shrink-0 w-8 text-right">{log.t}</span>
              <span className={clsx('flex-shrink-0 w-12 font-semibold', LEVEL_COLORS[log.level] ?? 'text-gray-400')}>
                {log.level}
              </span>
              <span className="text-gray-200 break-all">{log.msg}</span>
            </div>
          ))}
          <div ref={bottomRef} />
        </div>

        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-gray-400 cursor-pointer">
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={e => setAutoScroll(e.target.checked)}
              className="accent-harmony-500"
            />
            Auto-scroll
          </label>
          <span className="text-xs text-gray-600">{filteredLogs.length} ligne(s) affichée(s)</span>
          {polling && <span className="text-xs text-emerald-400 animate-pulse">● Live polling toutes les 3s</span>}
        </div>
      </div>
    </div>
  )
}
