import { useState, useEffect, useRef } from 'react'
import { RefreshCw, CheckCircle, XCircle, Loader2, Circle, Play, Ban } from 'lucide-react'
import { startRollingUpdate, getRollingUpdateStatus, cancelRollingUpdate } from '../api/rollingUpdate'
import type { RUSession, StartRollingUpdateParams } from '../api/rollingUpdate'
import { useAppStore } from '../store/appStore'

const CARD = { backgroundColor: '#16162a', border: '1px solid #2a2a4a' }
const INPUT_STYLE = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }

const DEMO_VMS = [
  { vmid: 100, node: 'pve01', name: 'nginx-prod' },
  { vmid: 101, node: 'pve01', name: 'postgres-db' },
  { vmid: 102, node: 'pve02', name: 'redis' },
  { vmid: 103, node: 'pve02', name: 'app-frontend' },
  { vmid: 200, node: 'pve01', name: 'nginx-ct', type: 'lxc' },
]

type ActionType = 'reboot' | 'snapshot' | 'command'

const PAUSE_OPTIONS = [5, 10, 30, 60]

function statusColor(status: string): string {
  switch (status) {
    case 'done':       return '#34d399'
    case 'error':      return '#f87171'
    case 'processing': return '#818cf8'
    default:           return '#6b7280'
  }
}

function StatusDot({ status }: { status: string }) {
  if (status === 'processing') {
    return <Loader2 size={16} className="animate-spin" style={{ color: statusColor(status) }} />
  }
  if (status === 'done') {
    return <CheckCircle size={16} style={{ color: statusColor(status) }} />
  }
  if (status === 'error') {
    return <XCircle size={16} style={{ color: statusColor(status) }} />
  }
  return <Circle size={16} style={{ color: statusColor(status) }} />
}

// Client-side demo simulation
function useDemoSession(
  params: StartRollingUpdateParams | null,
  clusterId: string
): RUSession | null {
  const [session, setSession] = useState<RUSession | null>(null)

  useEffect(() => {
    if (!params) return
    const vms = params.vm_list.map(v => ({ ...v, status: 'pending' as const }))
    const sess: RUSession = {
      id: 'demo-session',
      cluster_id: clusterId,
      status: 'running',
      action: params.action,
      vms,
      current_idx: 0,
      started_at: new Date().toISOString(),
    }
    setSession({ ...sess })

    let idx = 0
    const advance = () => {
      if (idx >= vms.length) {
        setSession(prev =>
          prev ? { ...prev, status: 'done', ended_at: new Date().toISOString() } : prev
        )
        return
      }
      setSession(prev => {
        if (!prev) return prev
        const updated = prev.vms.map((v, i) =>
          i === idx ? { ...v, status: 'processing' as const } : v
        )
        return { ...prev, vms: updated, current_idx: idx }
      })
      setTimeout(() => {
        setSession(prev => {
          if (!prev) return prev
          const updated = prev.vms.map((v, i) =>
            i === idx ? { ...v, status: 'done' as const } : v
          )
          return { ...prev, vms: updated }
        })
        idx++
        if (idx < vms.length) {
          setTimeout(advance, 2000)
        } else {
          setSession(prev =>
            prev ? { ...prev, status: 'done', ended_at: new Date().toISOString() } : prev
          )
        }
      }, 2000)
    }
    const t = setTimeout(advance, 500)
    return () => clearTimeout(t)
  }, [params, clusterId])

  return session
}

export default function RollingUpdate() {
  const clusters = useAppStore(s => s.clusters)

  // Setup state
  const [selectedCluster, setSelectedCluster] = useState(clusters[0]?.id ?? 'demo')
  const [action, setAction] = useState<ActionType>('reboot')
  const [command, setCommand] = useState('')
  const [selectedVms, setSelectedVms] = useState<Set<number>>(new Set(DEMO_VMS.map(v => v.vmid)))
  const [maxConcurrent, setMaxConcurrent] = useState(1)
  const [pauseSeconds, setPauseSeconds] = useState(5)

  // Session state
  const [session, setSession] = useState<RUSession | null>(null)
  const [demoParams, setDemoParams] = useState<StartRollingUpdateParams | null>(null)
  const [isDemo, setIsDemo] = useState(false)
  const [elapsedStr, setElapsedStr] = useState('0s')
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const demoSession = useDemoSession(demoParams, selectedCluster)

  // Elapsed time
  useEffect(() => {
    if (!session && !demoSession) return
    const s = session ?? demoSession
    if (!s) return
    const start = new Date(s.started_at).getTime()
    const update = () => {
      const diff = Math.floor((Date.now() - start) / 1000)
      setElapsedStr(diff < 60 ? `${diff}s` : `${Math.floor(diff / 60)}m${diff % 60}s`)
    }
    const t = setInterval(update, 1000)
    update()
    return () => clearInterval(t)
  }, [session, demoSession])

  // Poll real session
  useEffect(() => {
    if (!session || isDemo) return
    if (session.status !== 'running') {
      if (pollRef.current) clearInterval(pollRef.current)
      return
    }
    pollRef.current = setInterval(async () => {
      try {
        const updated = await getRollingUpdateStatus(selectedCluster, session.id)
        setSession(updated)
        if (updated.status !== 'running') {
          if (pollRef.current) clearInterval(pollRef.current)
        }
      } catch { /* ignore */ }
    }, 2000)
    return () => {
      if (pollRef.current) clearInterval(pollRef.current)
    }
  }, [session, isDemo, selectedCluster])

  const toggleVm = (vmid: number) => {
    setSelectedVms(prev => {
      const next = new Set(prev)
      if (next.has(vmid)) next.delete(vmid)
      else next.add(vmid)
      return next
    })
  }

  const handleStart = async () => {
    const vmList = DEMO_VMS.filter(v => selectedVms.has(v.vmid)).map(v => ({
      vmid: v.vmid,
      node: v.node,
      name: v.name,
    }))
    if (!vmList.length) return

    const params: StartRollingUpdateParams = {
      vm_list: vmList,
      action,
      command: action === 'command' ? command : undefined,
      max_concurrent: maxConcurrent,
      pause_seconds: pauseSeconds,
    }

    try {
      const s = await startRollingUpdate(selectedCluster, params)
      setSession(s)
      setIsDemo(false)
    } catch {
      // Demo fallback
      setIsDemo(true)
      setDemoParams(params)
    }
  }

  const handleCancel = async () => {
    if (isDemo) {
      setDemoParams(null)
      return
    }
    if (!session) return
    try {
      await cancelRollingUpdate(selectedCluster, session.id)
      setSession(prev => prev ? { ...prev, status: 'cancelled' } : prev)
    } catch { /* ignore */ }
  }

  const handleReset = () => {
    setSession(null)
    setDemoParams(null)
    setIsDemo(false)
  }

  const activeSession = isDemo ? demoSession : session
  const isRunning = activeSession?.status === 'running'
  const doneCount = activeSession?.vms.filter(v => v.status === 'done').length ?? 0
  const totalCount = activeSession?.vms.length ?? 0
  const progress = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0

  if (activeSession) {
    return (
      <div className="flex flex-col h-full" style={{ backgroundColor: '#0f0f1a' }}>
        <div className="flex items-center gap-3 px-6 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
          <RefreshCw size={20} className="text-harmony-400" />
          <h1 className="text-lg font-semibold text-white">Rolling Update</h1>
          <span
            className="ml-2 px-2 py-0.5 rounded-full text-xs"
            style={{
              backgroundColor: activeSession.status === 'done' ? '#052e16' : activeSession.status === 'cancelled' ? '#1c1917' : '#1e1b4b',
              color: activeSession.status === 'done' ? '#34d399' : activeSession.status === 'cancelled' ? '#9ca3af' : '#818cf8',
              border: '1px solid #2a2a4a',
            }}
          >
            {activeSession.status === 'running' ? 'En cours' : activeSession.status === 'done' ? 'Terminé' : 'Annulé'}
          </span>
          <span className="text-xs text-gray-500 ml-1">{elapsedStr}</span>
          <div className="ml-auto flex gap-2">
            {isRunning && (
              <button
                onClick={handleCancel}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-red-400 hover:text-red-300 transition-colors"
                style={INPUT_STYLE}
              >
                <Ban size={14} />
                Annuler
              </button>
            )}
            {!isRunning && (
              <button
                onClick={handleReset}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-harmony-400 hover:text-harmony-300 transition-colors"
                style={INPUT_STYLE}
              >
                <RefreshCw size={14} />
                Nouvelle session
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Progress bar */}
          <div className="rounded-xl p-4 space-y-3" style={CARD}>
            <div className="flex justify-between text-sm">
              <span className="text-gray-400">Progression globale</span>
              <span className="text-white font-medium">{doneCount}/{totalCount} VMs</span>
            </div>
            <div className="w-full h-2 rounded-full" style={{ backgroundColor: '#1a1a2e' }}>
              <div
                className="h-2 rounded-full transition-all duration-500"
                style={{ width: `${progress}%`, backgroundColor: '#818cf8' }}
              />
            </div>
          </div>

          {/* VM list */}
          <div className="rounded-xl overflow-hidden" style={CARD}>
            <div className="px-4 py-3" style={{ borderBottom: '1px solid #2a2a4a' }}>
              <p className="text-sm font-medium text-white">
                {activeSession.action === 'reboot' ? 'Redémarrage' : activeSession.action === 'snapshot' ? 'Snapshot' : 'Commande SSH'} des VMs
              </p>
            </div>
            <div className="divide-y" style={{ borderColor: '#2a2a4a' }}>
              {activeSession.vms.map((vm, i) => (
                <div key={vm.vmid} className="flex items-center gap-3 px-4 py-3">
                  <StatusDot status={vm.status} />
                  <div className="flex-1">
                    <p className="text-sm text-white">{vm.name}</p>
                    <p className="text-xs text-gray-500">VM {vm.vmid} — {vm.node}</p>
                  </div>
                  <span
                    className="text-xs px-2 py-0.5 rounded-full"
                    style={{
                      color: statusColor(vm.status),
                      backgroundColor: '#1a1a2e',
                      border: '1px solid #2a2a4a',
                    }}
                  >
                    {vm.status === 'pending' ? 'En attente' : vm.status === 'processing' ? 'En cours' : vm.status === 'done' ? 'Terminé' : 'Erreur'}
                  </span>
                  <span className="text-xs text-gray-600 w-4 text-right">{i + 1}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    )
  }

  // Setup wizard
  return (
    <div className="flex flex-col h-full" style={{ backgroundColor: '#0f0f1a' }}>
      <div className="flex items-center gap-3 px-6 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <RefreshCw size={20} className="text-harmony-400" />
        <h1 className="text-lg font-semibold text-white">Rolling Update</h1>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        <div className="max-w-2xl space-y-6">
          {/* Cluster selector */}
          <div className="rounded-xl p-5 space-y-3" style={CARD}>
            <h2 className="text-sm font-semibold text-white">Cluster cible</h2>
            <select
              value={selectedCluster}
              onChange={e => setSelectedCluster(e.target.value)}
              className="w-full text-sm text-gray-200 rounded-lg px-3 py-2 focus:outline-none"
              style={INPUT_STYLE}
            >
              {clusters.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
              {!clusters.length && <option value="demo">Cluster Demo</option>}
            </select>
          </div>

          {/* Action type */}
          <div className="rounded-xl p-5 space-y-3" style={CARD}>
            <h2 className="text-sm font-semibold text-white">Type d'action</h2>
            <div className="flex gap-3 flex-wrap">
              {(['reboot', 'snapshot', 'command'] as ActionType[]).map(a => (
                <label key={a} className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="action"
                    value={a}
                    checked={action === a}
                    onChange={() => setAction(a)}
                    className="accent-harmony-500"
                  />
                  <span className="text-sm text-gray-300">
                    {a === 'reboot' ? 'Redémarrage' : a === 'snapshot' ? 'Snapshot' : 'Commande SSH'}
                  </span>
                </label>
              ))}
            </div>
            {action === 'command' && (
              <input
                value={command}
                onChange={e => setCommand(e.target.value)}
                placeholder="ex: apt-get upgrade -y"
                className="w-full text-sm text-gray-200 rounded-lg px-3 py-2 focus:outline-none mt-2"
                style={INPUT_STYLE}
              />
            )}
          </div>

          {/* VM list */}
          <div className="rounded-xl p-5 space-y-3" style={CARD}>
            <h2 className="text-sm font-semibold text-white">
              VMs / LXCs ({selectedVms.size} sélectionné{selectedVms.size !== 1 ? 's' : ''})
            </h2>
            <div className="space-y-2">
              {DEMO_VMS.map(vm => (
                <label key={vm.vmid} className="flex items-center gap-3 cursor-pointer p-2 rounded-lg hover:bg-white/5 transition-colors">
                  <input
                    type="checkbox"
                    checked={selectedVms.has(vm.vmid)}
                    onChange={() => toggleVm(vm.vmid)}
                    className="accent-harmony-500"
                  />
                  <span className="text-sm text-gray-300 flex-1">{vm.name}</span>
                  <span className="text-xs text-gray-500">VM {vm.vmid}</span>
                  <span className="text-xs text-gray-600">{vm.node}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Options */}
          <div className="rounded-xl p-5 space-y-4" style={CARD}>
            <h2 className="text-sm font-semibold text-white">Options</h2>
            <div>
              <label className="block text-xs text-gray-400 mb-2">
                Concurrence max : {maxConcurrent} VM{maxConcurrent > 1 ? 's' : ''} simultanée{maxConcurrent > 1 ? 's' : ''}
              </label>
              <input
                type="range" min={1} max={3} step={1}
                value={maxConcurrent}
                onChange={e => setMaxConcurrent(Number(e.target.value))}
                className="w-full accent-harmony-500"
              />
              <div className="flex justify-between text-xs text-gray-600 mt-1">
                <span>1</span><span>2</span><span>3</span>
              </div>
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-2">Pause entre VMs</label>
              <div className="flex gap-2 flex-wrap">
                {PAUSE_OPTIONS.map(s => (
                  <button
                    key={s}
                    onClick={() => setPauseSeconds(s)}
                    className="px-3 py-1.5 rounded-lg text-xs transition-colors"
                    style={pauseSeconds === s
                      ? { backgroundColor: '#818cf8', color: '#fff' }
                      : INPUT_STYLE as React.CSSProperties
                    }
                  >
                    {s < 60 ? `${s}s` : `${s / 60}min`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Start button */}
          <button
            onClick={handleStart}
            disabled={selectedVms.size === 0}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-medium text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            style={{ backgroundColor: '#4f46e5' }}
          >
            <Play size={16} />
            Démarrer la mise à jour ({selectedVms.size} VM{selectedVms.size !== 1 ? 's' : ''})
          </button>
        </div>
      </div>
    </div>
  )
}
