import { useState, useEffect, useCallback, useRef } from 'react'
import {
  ScrollText, RefreshCw, ChevronRight, Circle,
  CheckCircle2, XCircle, Loader2, Terminal
} from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { listTasks, getTaskStatus, getTaskLog, TASK_TYPE_LABELS } from '../api/tasks'
import { fetchNodes } from '../api/nodes'
import type { PveTask, TaskLogLine, TaskStatus } from '../api/tasks'
import { format, fromUnixTime } from 'date-fns'
import { fr } from 'date-fns/locale'
import clsx from 'clsx'

// ── Demo data ─────────────────────────────────────────────────────────────────

const DEMO_TASKS: PveTask[] = [
  { upid: 'UPID:pve-01:000A:0001:65A1:qmstart:100:root@pam:',    node: 'pve-01', starttime: Date.now()/1000-120,    endtime: Date.now()/1000-110, type: 'qmstart',   id: '100', user: 'root@pam', status: 'OK' },
  { upid: 'UPID:pve-01:000B:0002:65A2:vzdump:101:root@pam:',     node: 'pve-01', starttime: Date.now()/1000-600,    endtime: Date.now()/1000-540, type: 'vzdump',    id: '101', user: 'root@pam', status: 'OK' },
  { upid: 'UPID:pve-02:000C:0003:65A3:qmmigrate:102:root@pam:',  node: 'pve-02', starttime: Date.now()/1000-3600,   endtime: Date.now()/1000-3540,type: 'qmmigrate', id: '102', user: 'root@pam', status: 'OK' },
  { upid: 'UPID:pve-01:000D:0004:65A4:qmstop:103:root@pam:',     node: 'pve-01', starttime: Date.now()/1000-7200,   endtime: Date.now()/1000-7190,type: 'qmstop',    id: '103', user: 'root@pam', status: 'ERROR: VM is locked' },
  { upid: 'UPID:pve-02:000E:0005:65A5:aptupdate::root@pam:',     node: 'pve-02', starttime: Date.now()/1000-86400,  endtime: Date.now()/1000-86390,type: 'aptupdate', id: '',    user: 'root@pam', status: 'OK' },
  { upid: 'UPID:pve-01:000F:0006:65A6:vzdump:100:root@pam:',     node: 'pve-01', starttime: Date.now()/1000-172800, endtime: Date.now()/1000-172740,type: 'vzdump',  id: '100', user: 'root@pam', status: 'OK' },
]

const DEMO_LOG: TaskLogLine[] = [
  { n: 1,  t: '2024-01-15 02:00:01 starting task UPID:pve-01:000B:0002:65A2:vzdump:101:root@pam:' },
  { n: 2,  t: '2024-01-15 02:00:01 INFO: Backup started. Backup mode=snapshot, exclude-path=[...]' },
  { n: 3,  t: '2024-01-15 02:00:02 INFO: creating vzdump archive /var/lib/vz/dump/vzdump-qemu-101-2024_01_15-02_00_01.zst' },
  { n: 4,  t: '2024-01-15 02:00:03 INFO: started backup task, upid: UPID:pve-01:000B:...' },
  { n: 5,  t: '2024-01-15 02:00:04 INFO: status = running' },
  { n: 6,  t: '2024-01-15 02:00:10 INFO: transferred 512MB in 6s (85 MB/s)' },
  { n: 7,  t: '2024-01-15 02:00:30 INFO: transferred 1.8GB in 26s (71 MB/s)' },
  { n: 8,  t: '2024-01-15 02:01:00 INFO: archive file size: 2.1GB' },
  { n: 9,  t: '2024-01-15 02:01:01 INFO: Backup job finished successfully' },
  { n: 10, t: 'TASK OK' },
]

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtDate(ts: number) {
  return format(fromUnixTime(ts), 'dd MMM HH:mm:ss', { locale: fr })
}

function fmtDuration(start: number, end?: number) {
  const secs = Math.round((end ?? Date.now() / 1000) - start)
  if (secs < 60)  return `${secs}s`
  if (secs < 3600) return `${Math.floor(secs/60)}m${secs%60}s`
  return `${Math.floor(secs/3600)}h${Math.floor((secs%3600)/60)}m`
}

function taskLabel(type: string) {
  return TASK_TYPE_LABELS[type] ?? type
}

function taskStatusKind(task: PveTask): 'ok' | 'error' | 'running' | 'unknown' {
  const s = (task.status ?? '').toLowerCase()
  if (s === 'ok') return 'ok'
  if (s.startsWith('error') || s.startsWith('warn')) return 'error'
  if (!s || s === 'running') return 'running'
  return 'unknown'
}

function StatusIcon({ kind, size = 14 }: { kind: string; size?: number }) {
  if (kind === 'ok')      return <CheckCircle2 size={size} className="text-emerald-400 flex-shrink-0" />
  if (kind === 'error')   return <XCircle      size={size} className="text-red-400 flex-shrink-0" />
  if (kind === 'running') return <Loader2      size={size} className="text-harmony-400 animate-spin flex-shrink-0" />
  return <Circle size={size} className="text-gray-500 flex-shrink-0" />
}

// Coloration d'une ligne de log
function logLineColor(text: string): string {
  const t = text.toLowerCase()
  if (t === 'task ok' || t.endsWith('task ok')) return 'text-emerald-400 font-semibold'
  if (t.includes('error') || t.includes('failed') || t.includes('task error')) return 'text-red-400'
  if (t.includes('warn')) return 'text-yellow-400'
  if (t.startsWith('info:') || t.includes(' info:')) return 'text-gray-300'
  if (t.startsWith('2')) return 'text-gray-500'  // timestamp lines
  return 'text-gray-400'
}

// ── Log Viewer ────────────────────────────────────────────────────────────────

function LogViewer({
  task, clusterId, onClose,
}: {
  task: PveTask
  clusterId: string
  onClose: () => void
}) {
  const [lines,       setLines]       = useState<TaskLogLine[]>([])
  const [liveStatus,  setLiveStatus]  = useState<TaskStatus | null>(null)
  const [loading,     setLoading]     = useState(true)
  const [autoScroll,  setAutoScroll]  = useState(true)
  const bottomRef = useRef<HTMLDivElement>(null)
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const isRunning = !task.status || task.status === 'running' ||
    (liveStatus?.status === 'running')

  const fetchLog = useCallback(async (start = 0) => {
    try {
      const res = await getTaskLog(clusterId, task.node, task.upid, start, 500)
        .catch(() => ({ log: DEMO_LOG, start: 0 }))
      if (start === 0) {
        setLines(res.log)
      } else {
        setLines(prev => {
          const existing = new Set(prev.map(l => l.n))
          const news = res.log.filter(l => !existing.has(l.n))
          return news.length > 0 ? [...prev, ...news] : prev
        })
      }
    } finally {
      setLoading(false)
    }
  }, [clusterId, task.node, task.upid])

  const fetchStatus = useCallback(async () => {
    try {
      const st = await getTaskStatus(clusterId, task.node, task.upid)
        .catch(() => null)
      if (st) setLiveStatus(st)
      return st
    } catch {
      return null
    }
  }, [clusterId, task.node, task.upid])

  // Chargement initial
  useEffect(() => {
    setLines([])
    setLoading(true)
    setLiveStatus(null)
    fetchLog(0)
    fetchStatus()
  }, [task.upid])

  // Polling si tâche en cours
  useEffect(() => {
    if (!isRunning) {
      if (pollingRef.current) clearInterval(pollingRef.current)
      return
    }
    pollingRef.current = setInterval(async () => {
      const currentLines = lines
      await fetchLog(currentLines.length)
      const st = await fetchStatus()
      if (st?.status === 'stopped') {
        if (pollingRef.current) clearInterval(pollingRef.current)
      }
    }, 2000)
    return () => { if (pollingRef.current) clearInterval(pollingRef.current) }
  }, [isRunning, lines.length])

  // Auto-scroll
  useEffect(() => {
    if (autoScroll && bottomRef.current) {
      bottomRef.current.scrollIntoView({ behavior: 'smooth' })
    }
  }, [lines.length, autoScroll])

  const exitStatus = liveStatus?.exitstatus ?? task.status ?? ''
  const finalKind  = exitStatus === 'OK' ? 'ok'
    : exitStatus.startsWith('ERROR') ? 'error'
    : isRunning ? 'running' : 'unknown'

  return (
    <div className="card flex flex-col" style={{ height: '520px' }}>
      {/* Header */}
      <div className="flex items-center justify-between pb-3" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <div className="flex items-center gap-2 min-w-0">
          <StatusIcon kind={finalKind} />
          <div className="min-w-0">
            <p className="text-sm font-medium text-white truncate">
              {taskLabel(task.type)}
              {task.id && <span className="text-gray-500 ml-1 font-mono">#{task.id}</span>}
            </p>
            <p className="text-[11px] text-gray-500">
              {task.node} · {fmtDate(task.starttime)}
              {task.endtime && <span> · {fmtDuration(task.starttime, task.endtime)}</span>}
              {isRunning && <span className="text-harmony-400 ml-1">· en cours…</span>}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <label className="flex items-center gap-1 text-xs text-gray-500 cursor-pointer select-none">
            <input type="checkbox" checked={autoScroll}
                   onChange={e => setAutoScroll(e.target.checked)}
                   className="accent-harmony-500" />
            auto-scroll
          </label>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-300 text-xs px-2 py-1 rounded"
                  style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}>
            Fermer
          </button>
        </div>
      </div>

      {/* Corps — log */}
      <div className="flex-1 overflow-y-auto mt-3 font-mono text-xs leading-relaxed"
           style={{ backgroundColor: '#0a0a14', borderRadius: '6px', padding: '12px' }}>
        {loading ? (
          <div className="flex items-center gap-2 text-gray-500">
            <Loader2 size={13} className="animate-spin" />
            Chargement du log…
          </div>
        ) : lines.length === 0 ? (
          <p className="text-gray-600">Aucune sortie disponible.</p>
        ) : (
          lines.map(line => (
            <div key={line.n} className={clsx('whitespace-pre-wrap break-all', logLineColor(line.t))}>
              <span className="text-gray-700 select-none mr-3 text-[10px]">
                {String(line.n).padStart(4, ' ')}
              </span>
              {line.t}
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {/* Footer */}
      {!loading && (
        <div className="flex items-center justify-between pt-2 text-[11px] text-gray-600">
          <span>{lines.length} ligne{lines.length > 1 ? 's' : ''}</span>
          {exitStatus && (
            <span className={finalKind === 'ok' ? 'text-emerald-400' : finalKind === 'error' ? 'text-red-400' : 'text-harmony-400'}>
              {exitStatus}
            </span>
          )}
        </div>
      )}
    </div>
  )
}

// ── Page principale ────────────────────────────────────────────────────────────

export default function Tasks() {
  const clusters = useAppStore(s => s.clusters)

  const [clusterId,   setClusterId]   = useState(() => clusters[0]?.id ?? '')
  const [node,        setNode]        = useState('')
  const [allNodes,    setAllNodes]    = useState<string[]>([])
  const [tasks,       setTasks]       = useState<PveTask[]>([])
  const [loading,     setLoading]     = useState(true)
  const [selectedTask, setSelectedTask] = useState<PveTask | null>(null)
  const [filterType,  setFilterType]  = useState('all')
  const [filterStatus, setFilterStatus] = useState('all')

  // Charger les noeuds du cluster
  useEffect(() => {
    if (!clusterId) return
    fetchNodes(clusterId)
      .then(ns => {
        const names = ns.map((n: any) => n.node)
        setAllNodes(names)
        if (!node && names.length > 0) setNode(names[0])
      })
      .catch(() => {
        setAllNodes(['pve-01', 'pve-02'])
        setNode('pve-01')
      })
  }, [clusterId])

  const load = useCallback(async () => {
    if (!clusterId || !node) return
    setLoading(true)
    try {
      const ts = await listTasks(clusterId, node, 100)
      setTasks(ts.length > 0 ? ts : DEMO_TASKS)
    } catch {
      setTasks(DEMO_TASKS)
    } finally {
      setLoading(false)
    }
  }, [clusterId, node])

  useEffect(() => { load() }, [load])

  // Filtres
  const types = ['all', ...new Set(tasks.map(t => t.type))]
  const filtered = tasks.filter(t => {
    if (filterType !== 'all' && t.type !== filterType) return false
    if (filterStatus !== 'all') {
      const k = taskStatusKind(t)
      if (filterStatus === 'ok' && k !== 'ok') return false
      if (filterStatus === 'error' && k !== 'error') return false
      if (filterStatus === 'running' && k !== 'running') return false
    }
    return true
  })

  const errorCount   = tasks.filter(t => taskStatusKind(t) === 'error').length
  const runningCount = tasks.filter(t => taskStatusKind(t) === 'running').length

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-white flex items-center gap-2">
            <ScrollText size={20} className="text-harmony-400" />
            Logs &amp; Tâches
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {runningCount > 0 && <span className="text-harmony-400">{runningCount} en cours · </span>}
            {errorCount > 0 && <span className="text-red-400">{errorCount} en erreur · </span>}
            {tasks.length} tâches
          </p>
        </div>
        <div className="flex items-center gap-2">
          {clusters.length > 1 && (
            <select value={clusterId} onChange={e => setClusterId(e.target.value)}
                    className="text-sm text-gray-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-harmony-500"
                    style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}>
              {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          <select value={node} onChange={e => setNode(e.target.value)}
                  className="text-sm text-gray-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-harmony-500"
                  style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}>
            {allNodes.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
          <button onClick={load}
                  className="p-1.5 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-[#1a1a2e]">
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Panneau log viewer */}
      {selectedTask && (
        <LogViewer
          task={selectedTask}
          clusterId={clusterId}
          onClose={() => setSelectedTask(null)}
        />
      )}

      {/* Filtres */}
      <div className="flex items-center gap-3 flex-wrap">
        {/* Filtre statut */}
        <div className="flex gap-1 p-1 rounded-lg" style={{ backgroundColor: '#1a1a2e' }}>
          {(['all', 'running', 'ok', 'error'] as const).map(s => (
            <button key={s} onClick={() => setFilterStatus(s)}
                    className={clsx(
                      'px-2.5 py-1 rounded text-xs font-medium transition-colors',
                      filterStatus === s ? 'bg-harmony-600 text-white' : 'text-gray-400 hover:text-gray-200'
                    )}>
              {s === 'all' ? 'Tous' : s === 'running' ? 'En cours' : s === 'ok' ? 'OK' : 'Erreur'}
            </button>
          ))}
        </div>

        {/* Filtre type */}
        <select value={filterType} onChange={e => setFilterType(e.target.value)}
                className="text-xs text-gray-300 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-harmony-500"
                style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}>
          <option value="all">Tous les types</option>
          {types.filter(t => t !== 'all').map(t => (
            <option key={t} value={t}>{taskLabel(t) ?? t}</option>
          ))}
        </select>
      </div>

      {/* Liste des tâches */}
      <div className="card">
        {loading ? (
          <div className="animate-pulse space-y-2">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="h-12 rounded" style={{ backgroundColor: '#1a1a2e' }} />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-10">
            <Terminal size={28} className="mx-auto text-gray-600 mb-2" />
            <p className="text-sm text-gray-500">Aucune tâche</p>
          </div>
        ) : (
          <div className="space-y-px">
            {filtered.map(task => {
              const kind     = taskStatusKind(task)
              const isActive = selectedTask?.upid === task.upid
              return (
                <button
                  key={task.upid}
                  onClick={() => setSelectedTask(isActive ? null : task)}
                  className={clsx(
                    'w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-left',
                    isActive
                      ? 'bg-harmony-600/20 border border-harmony-500/30'
                      : 'hover:bg-[#1a1a2e]'
                  )}
                >
                  <StatusIcon kind={kind} size={13} />

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-white font-medium">
                        {taskLabel(task.type)}
                      </span>
                      {task.id && (
                        <span className="text-xs font-mono text-gray-500">#{task.id}</span>
                      )}
                      {kind === 'error' && task.status && (
                        <span className="text-[11px] text-red-400 truncate hidden sm:block" style={{ maxWidth: '200px' }}>
                          {task.status}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-500">
                      {task.node} · {task.user} · {fmtDate(task.starttime)}
                      {task.endtime && (
                        <span className="ml-1">· {fmtDuration(task.starttime, task.endtime)}</span>
                      )}
                    </p>
                  </div>

                  <ChevronRight size={13} className={clsx(
                    'text-gray-600 flex-shrink-0 transition-transform',
                    isActive && 'rotate-90'
                  )} />
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
