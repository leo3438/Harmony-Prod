import { useEffect, useRef, useState } from 'react'
import { Header } from '../components/layout/Header'
import { getAggregatedLogs } from '../api/sysadmin'
import type { LogEntry } from '../api/sysadmin'
import { errorMessage } from '../api/errors'
import { LoadError } from '../components/ui/LoadError'
import { useAppStore } from '../store/appStore'
import { FileText, Search, Download, Filter, Circle } from 'lucide-react'

const CARD = { backgroundColor: '#16162a', border: '1px solid #2a2a4a' }
const INPUT = { backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }

const LEVEL_COLOR: Record<string, string> = {
  error: '#ef4444', warn: '#f59e0b', warning: '#f59e0b', info: '#6366f1', debug: '#6b7280'
}

function LogLine({ entry }: { entry: LogEntry }) {
  const color = LEVEL_COLOR[entry.level?.toLowerCase() ?? 'info'] ?? '#6366f1'
  return (
    <div className="flex items-start gap-3 py-1 px-3 hover:bg-white/5 group font-mono text-xs">
      <span className="text-gray-600 flex-shrink-0 w-36 truncate">{new Date(entry.timestamp).toLocaleTimeString('fr-FR', { hour12: false })}</span>
      <span className="flex-shrink-0 w-20 truncate text-harmony-300">{entry.vm_name || entry.source}</span>
      <Circle size={6} className="flex-shrink-0 mt-1" style={{ color, fill: color }} />
      <span className="flex-shrink-0 w-12" style={{ color }}>{entry.level?.toUpperCase()}</span>
      <span className="text-gray-300 break-all">{entry.message}</span>
    </div>
  )
}

export default function LogAggregation() {
  const { clusters, selectedCluster } = useAppStore()
  const activeCluster = selectedCluster ?? clusters[0]?.id
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [level, setLevel] = useState('all')
  const [vm, setVm] = useState('all')
  const [autoScroll, setAutoScroll] = useState(true)
  const bottomRef = useRef<HTMLDivElement>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const load = () => {
    setLoading(true)
    getAggregatedLogs(activeCluster)
      .then(l => { setLogs(l); setError(null) })
      .catch(e => { setLogs([]); setError(errorMessage(e)) })
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
    timerRef.current = setInterval(load, 10000)
    return () => { if (timerRef.current) clearInterval(timerRef.current) }
  }, [activeCluster])

  useEffect(() => {
    if (autoScroll) bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [logs, autoScroll])

  const vms = [...new Set(logs.map(l => l.vm_name || l.source).filter(Boolean))]

  const filtered = logs.filter(l => {
    const matchLevel = level === 'all' || (l.level?.toLowerCase() ?? 'info') === level
    const matchVm = vm === 'all' || (l.vm_name || l.source) === vm
    const matchSearch = !search || l.message.toLowerCase().includes(search.toLowerCase())
    return matchLevel && matchVm && matchSearch
  })

  const exportLogs = () => {
    const text = filtered.map(l => `[${l.timestamp}] [${l.vm_name || l.source}] [${l.level}] ${l.message}`).join('\n')
    const blob = new Blob([text], { type: 'text/plain' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `logs-${activeCluster}-${Date.now()}.txt`
    a.click()
  }

  return (
    <div className="flex flex-col h-full">
      <Header title="Log Aggregation" loading={loading} onRefresh={load} />
      <div className="flex-1 overflow-hidden flex flex-col p-6 gap-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">Agrégation de Logs</h1>
            <p className="text-sm text-gray-400 mt-0.5">{filtered.length} entrées · mise à jour toutes les 10s</p>
          </div>
          <button onClick={exportLogs} className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-harmony-400 hover:bg-harmony-900/20 transition-colors"
            style={{ border: '1px solid rgba(99,102,241,0.3)' }}>
            <Download size={13} /> Exporter
          </button>
        </div>

        {/* Filters */}
        <div className="flex items-center gap-3 flex-wrap">
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Filtrer les logs…"
              className="pl-8 pr-3 py-1.5 text-xs text-gray-200 rounded-lg outline-none focus:ring-1 focus:ring-harmony-500 w-52" style={INPUT} />
          </div>
          <div className="flex items-center gap-1">
            <Filter size={13} className="text-gray-500" />
            <select value={level} onChange={e => setLevel(e.target.value)}
              className="text-xs text-gray-200 rounded-lg px-2 py-1.5 outline-none" style={INPUT}>
              <option value="all">Tous niveaux</option>
              <option value="error">Error</option>
              <option value="warn">Warn</option>
              <option value="info">Info</option>
              <option value="debug">Debug</option>
            </select>
          </div>
          <select value={vm} onChange={e => setVm(e.target.value)}
            className="text-xs text-gray-200 rounded-lg px-2 py-1.5 outline-none" style={INPUT}>
            <option value="all">Toutes VMs</option>
            {vms.map(v => <option key={v} value={v}>{v}</option>)}
          </select>
          <label className="flex items-center gap-2 text-xs text-gray-400 cursor-pointer ml-auto">
            <input type="checkbox" checked={autoScroll} onChange={e => setAutoScroll(e.target.checked)} />
            Auto-scroll
          </label>
        </div>

        <LoadError message={error} />

        {/* Log viewer */}
        <div className="flex-1 rounded-xl overflow-hidden" style={CARD}>
          <div className="flex items-center gap-3 px-3 py-2 border-b" style={{ backgroundColor: '#0f0f1a', borderColor: '#2a2a4a' }}>
            <div className="flex gap-1.5">
              <div className="w-3 h-3 rounded-full bg-red-500/70" />
              <div className="w-3 h-3 rounded-full bg-yellow-500/70" />
              <div className="w-3 h-3 rounded-full bg-emerald-500/70" />
            </div>
            <span className="text-xs text-gray-500 font-mono">live logs — {activeCluster}</span>
          </div>
          <div className="overflow-y-auto h-full pb-4" style={{ maxHeight: 'calc(100% - 40px)' }}>
            {filtered.length === 0 ? (
              <div className="flex items-center justify-center h-full">
                <div className="text-center">
                  <FileText size={32} className="mx-auto mb-3 text-gray-700" />
                  <p className="text-gray-500 text-sm">{error ? 'Journal indisponible' : 'Aucun log correspondant'}</p>
                </div>
              </div>
            ) : (
              <>
                {filtered.map((entry, i) => <LogLine key={i} entry={entry} />)}
                <div ref={bottomRef} />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
