import { useEffect, useState } from 'react'
import { Ban, CheckCircle, Circle, Loader2, MinusCircle, Play, RefreshCw, XCircle } from '../../components/ui/icon'
import { Header } from '../../components/layout/Header'
import { getClusterVms } from '../../api/clusters'
import { errorMessage } from '../../api/errors'
import { cancelRollingUpdate, getLastRollingUpdate, getRollingUpdateStatus, startRollingUpdate } from '../../api/nodes/rollingUpdate'
import type { RUSession, RUVm } from '../../api/nodes/rollingUpdate'
import type { Vm } from '../../api/types'
import { useAppStore } from '../../store/appStore'

const CARD = { backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }
const INPUT = { backgroundColor: 'var(--hov)', border: '1px solid var(--line)' }
const POLL_MS = 2000
const PAUSES = [0, 5, 30, 60, 300]

const ACTIONS = { reboot: 'Redémarrage', snapshot: 'Snapshot', command: 'Commande' }

const SESSION = {
  running:    { label: 'En cours',  color: 'var(--acc)' },
  cancelling: { label: 'Arrêt après les VM en cours', color: 'var(--warn)' },
  done:       { label: 'Terminé',   color: 'var(--ok)' },
  failed:     { label: 'Arrêté sur une erreur', color: 'var(--err)' },
  cancelled:  { label: 'Annulé',    color: 'var(--mut)' },
}

const VM: Record<RUVm['status'], { label: string; color: string; icon: React.ReactNode }> = {
  pending:    { label: 'En attente', color: 'var(--mut)', icon: <Circle size={16} /> },
  processing: { label: 'En cours',   color: 'var(--acc)', icon: <Loader2 size={16} className="animate-spin" /> },
  done:       { label: 'Terminé',    color: 'var(--ok)', icon: <CheckCircle size={16} /> },
  error:      { label: 'Erreur',     color: 'var(--err)', icon: <XCircle size={16} /> },
  skipped:    { label: 'Ignorée',    color: 'var(--mut)', icon: <MinusCircle size={16} /> },
}

const isActive = (s: RUSession | null) => s?.status === 'running' || s?.status === 'cancelling'

export default function RollingUpdate() {
  const { clusters, selectedCluster, addToast } = useAppStore()
  const [clusterId, setClusterId] = useState(selectedCluster ?? clusters[0]?.id ?? '')
  const [vms, setVms] = useState<Vm[]>([])
  const [loadError, setLoadError] = useState('')
  const [chosen, setChosen] = useState<Set<number>>(new Set())
  const [action, setAction] = useState<RUSession['action']>('reboot')
  const [command, setCommand] = useState('')
  const [maxConcurrent, setMaxConcurrent] = useState(1)
  const [pause, setPause] = useState(5)
  const [confirming, setConfirming] = useState(false)
  const [starting, setStarting] = useState(false)
  const [session, setSession] = useState<RUSession | null>(null)
  const [pollFailed, setPollFailed] = useState(false)

  // Real VMs of the cluster, and the session that may already be running there
  useEffect(() => {
    let current = true
    setVms([])
    setChosen(new Set())
    setConfirming(false)
    setLoadError('')
    if (!clusterId) return
    getClusterVms(clusterId)
      .then(list => { if (current) setVms(list.filter(v => !v.template)) })
      .catch(e => { if (current) setLoadError(errorMessage(e)) })
    getLastRollingUpdate(clusterId)
      .then(s => { if (current && isActive(s)) setSession(s) })
      .catch(() => {})
    return () => { current = false }
  }, [clusterId])

  const activeId = isActive(session) ? session!.id : null
  useEffect(() => {
    if (!activeId) return
    const timer = setInterval(() => {
      getRollingUpdateStatus(clusterId, activeId)
        .then(s => { setSession(s); setPollFailed(false) })
        .catch(() => setPollFailed(true))
    }, POLL_MS)
    return () => { clearInterval(timer); setPollFailed(false) }
  }, [activeId, clusterId])

  // Any change asks for a new confirmation
  useEffect(() => { setConfirming(false) }, [chosen, action, command, maxConcurrent, pause])

  const toggle = (vmid: number) => setChosen(prev => {
    const next = new Set(prev)
    if (!next.delete(vmid)) next.add(vmid)
    return next
  })

  const start = async () => {
    setStarting(true)
    try {
      setSession(await startRollingUpdate(clusterId, {
        vm_list: vms.filter(v => chosen.has(v.vmid)).map(v => ({ vmid: v.vmid })),
        action, command: action === 'command' ? command : undefined,
        max_concurrent: maxConcurrent, pause_seconds: pause,
      }))
    } catch (e) {
      addToast(`Lancement impossible : ${errorMessage(e)}`, 'error')
    } finally {
      setStarting(false)
      setConfirming(false)
    }
  }

  const cancel = async () => {
    if (!session) return
    try {
      setSession(await cancelRollingUpdate(clusterId, session.id))
    } catch (e) {
      addToast(`Annulation impossible : ${errorMessage(e)}`, 'error')
    }
  }

  if (session) {
    const s = SESSION[session.status]
    const count = session.vms.filter(v => v.status !== 'pending' && v.status !== 'processing').length
    return (
      <div className="flex flex-col h-full">
        <Header title="Actions en chaîne sur les machines" subtitle={ACTIONS[session.action]} />
        <div className="px-4 md:px-6 pt-4 pb-16 flex-1 overflow-y-auto space-y-4">
          <div className="flex items-center gap-3">
            <span className="text-sm font-medium" style={{ color: s.color }}>{s.label}</span>
            <span className="text-sm text-gray-400">{count}/{session.vms.length}</span>
            <span className="flex-1" />
            {session.status === 'running' && (
              <button onClick={cancel} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-red-400" style={INPUT}><Ban size={14} /> Annuler</button>
            )}
            {(!isActive(session) || pollFailed) && (
              <button onClick={() => setSession(null)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-harmony-400" style={INPUT}><RefreshCw size={14} /> Nouvelle session</button>
            )}
          </div>
          {pollFailed && <p className="rounded-xl p-4 text-sm text-yellow-300" style={CARD}>Le suivi ne répond plus : l'état affiché n'est peut-être plus à jour.</p>}
          <div className="rounded-xl divide-y divide-[var(--line)]" style={CARD}>
            {session.vms.map(vm => (
              <div key={vm.vmid} className="flex items-start gap-3 px-4 py-3">
                <span style={{ color: VM[vm.status].color }}>{VM[vm.status].icon}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-white">{vm.name} <span className="text-xs text-gray-500">#{vm.vmid} · {vm.node}</span></p>
                  {vm.message && <p className="text-xs text-gray-400 whitespace-pre-wrap break-words">{vm.message}</p>}
                </div>
                <span className="text-xs" style={{ color: VM[vm.status].color }}>{VM[vm.status].label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full">
      <Header title="Actions en chaîne sur les machines" subtitle="La première erreur arrête la suite" />
      <div className="px-4 md:px-6 pt-4 pb-16 flex-1 overflow-y-auto">
        <div className="space-y-4">
          <select value={clusterId} onChange={e => setClusterId(e.target.value)} className="field w-full" aria-label="Cluster">
            {!clusters.length && <option value="">Aucun cluster</option>}
            {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>

          <div className="rounded-xl p-5 space-y-3" style={CARD}>
            <h2 className="text-sm font-semibold text-white">Action</h2>
            <div className="flex gap-4">
              {(Object.keys(ACTIONS) as RUSession['action'][]).map(a => (
                <label key={a} className="flex items-center gap-2 text-sm text-gray-300">
                  <input type="radio" name="action" checked={action === a} onChange={() => setAction(a)} /> {ACTIONS[a]}
                </label>
              ))}
            </div>
            {action === 'command' && (
              <>
                <input value={command} onChange={e => setCommand(e.target.value)} placeholder="apt-get update && apt-get -y upgrade"
                  className="field w-full font-mono" aria-label="Commande" />
                <p className="text-xs text-gray-500">Lancée en root. Une VM a besoin de l'agent invité QEMU ; un conteneur, d'un cluster connecté par mot de passe.</p>
              </>
            )}
          </div>

          <div className="rounded-xl p-5 space-y-2" style={CARD}>
            <div className="flex justify-between">
              <h2 className="text-sm font-semibold text-white">VM et conteneurs ({chosen.size} choisi{chosen.size > 1 ? 's' : ''})</h2>
              {vms.length > 0 && (
                <button className="text-xs text-harmony-400" onClick={() => setChosen(chosen.size === vms.length ? new Set() : new Set(vms.map(v => v.vmid)))}>
                  {chosen.size === vms.length ? 'Aucun' : 'Tous'}
                </button>
              )}
            </div>
            {loadError && <p className="text-sm text-red-300">Impossible de lire les VM : {loadError}</p>}
            {!loadError && vms.length === 0 && <p className="text-sm text-gray-500">Aucune VM</p>}
            {vms.map(vm => (
              <label key={vm.vmid} className="flex items-center gap-3 p-1 text-sm text-gray-300">
                <input type="checkbox" checked={chosen.has(vm.vmid)} onChange={() => toggle(vm.vmid)} />
                <span className="flex-1">{vm.name}</span>
                <span className="text-xs text-gray-500">#{vm.vmid} · {vm.node}{vm.status !== 'running' && ' · arrêtée'}</span>
              </label>
            ))}
          </div>

          <div className="rounded-xl p-5 flex gap-6" style={CARD}>
            <label className="text-xs text-gray-400">VM en même temps
              <select value={maxConcurrent} onChange={e => setMaxConcurrent(Number(e.target.value))} className="field block mt-1">
                {[1, 2, 3].map(n => <option key={n}>{n}</option>)}
              </select>
            </label>
            <label className="text-xs text-gray-400">Pause entre les groupes
              <select value={pause} onChange={e => setPause(Number(e.target.value))} className="field block mt-1">
                {PAUSES.map(n => <option key={n} value={n}>{n < 60 ? `${n} s` : `${n / 60} min`}</option>)}
              </select>
            </label>
          </div>

          <button
            onClick={() => confirming ? start() : setConfirming(true)}
            disabled={starting || chosen.size === 0 || (action === 'command' && !command.trim())}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-medium text-white disabled:opacity-40"
            style={{ backgroundColor: confirming ? 'var(--err)' : 'var(--acc)' }}
          >
            <Play size={16} />
            {confirming ? `Confirmer : ${ACTIONS[action].toLowerCase()} sur ${chosen.size} machine${chosen.size > 1 ? 's' : ''}` : 'Démarrer'}
          </button>
        </div>
      </div>
    </div>
  )
}
