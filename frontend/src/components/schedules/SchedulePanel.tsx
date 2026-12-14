import { useFetch } from '../../hooks/useFetch'
import type { Vm } from '../../api/types'
import { LoadError } from '../ui/LoadError'
import { errorMessage } from '../../api/errors'
import { useState, useEffect, useCallback } from 'react'
import {
  CalendarClock, Plus, Trash2, ToggleLeft, ToggleRight,
  Play, Loader2, RefreshCw, ChevronDown, ChevronUp
} from 'lucide-react'
import { useAppStore } from '../../store/appStore'
import {
  listSchedules, createSchedule, deleteSchedule,
  toggleSchedule, runScheduleNow,
} from '../../api/schedules'
import type { Schedule, ScheduleCreate, ScheduleAction, DayOfWeek } from '../../api/schedules'
import clsx from 'clsx'
import { format, parseISO } from 'date-fns'
import { fr } from 'date-fns/locale'

// ── Constants ────────────────────────────────────────────────────────────────

const DAY_LABELS = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam']
const ALL_DAYS: DayOfWeek[] = [0,1,2,3,4,5,6]

const ACTION_LABELS: Record<ScheduleAction, string> = {
  start: 'Démarrer', stop: 'Arrêter', reboot: 'Redémarrer',
  shutdown: 'Arrêt propre', snapshot: 'Snapshot', backup: 'Backup',
}
const ACTION_COLORS: Record<ScheduleAction, string> = {
  start: 'text-emerald-400', stop: 'text-red-400', reboot: 'text-yellow-400',
  shutdown: 'text-orange-400', snapshot: 'text-harmony-400', backup: 'text-blue-400',
}

function fmtDate(s?: string | null) {
  if (!s) return '—'
  try { return format(parseISO(s), 'dd MMM HH:mm', { locale: fr }) }
  catch { return s }
}

function DayBadge({ day, active }: { day: number; active: boolean }) {
  return (
    <span className={clsx(
      'text-[10px] font-medium w-7 h-5 flex items-center justify-center rounded',
      active ? 'bg-harmony-600/70 text-white' : 'bg-[#1a1a2e] text-gray-600'
    )}>
      {DAY_LABELS[day]}
    </span>
  )
}

// ── Form ─────────────────────────────────────────────────────────────────────

/** When given, only this VM is concerned */
export interface ScheduleTarget { clusterId: string; vmid: number }

interface FormProps {
  target?: ScheduleTarget
  clusters: { id: string; name: string }[]
  onSave: (data: ScheduleCreate) => Promise<void>
  onCancel: () => void
}

function ScheduleForm({ target, clusters, onSave, onCancel }: FormProps) {
  const [name,      setName]      = useState('')
  const [clusterId, setClusterId] = useState(target?.clusterId ?? clusters[0]?.id ?? '')
  const [chosenVm,  setChosenVm]  = useState(0)
  const [chosenStorage, setStorage] = useState('')
  const [action,    setAction]    = useState<ScheduleAction>('backup')
  const [snapName,  setSnapName]  = useState('auto')
  const [keepLast,  setKeepLast]  = useState('7')
  const [hour,      setHour]      = useState('2')
  const [minute,    setMinute]    = useState('0')
  const [days,      setDays]      = useState<Set<DayOfWeek>>(new Set([1,2,3,4,5]))
  const [saving,    setSaving]    = useState(false)

  const { data: vmData, error: vmsError } = useFetch<{ vms: Vm[] }>(clusterId ? `/clusters/${clusterId}/vms` : null)
  const vms = (vmData?.vms ?? []).filter(v => v.type === 'qemu' || v.type === 'lxc')
  const vm = target ? vms.find(v => v.vmid === target.vmid) : vms.find(v => v.vmid === chosenVm) ?? vms[0]
  const isBackup = action === 'backup'
  const { data: storageData, error: storagesError } = useFetch<{ storages: { storage: string }[] }>(
    isBackup && vm ? `/clusters/${clusterId}/nodes/${vm.node}/backup-storages` : null)
  const storages = (storageData?.storages ?? []).map(s => s.storage)
  const storage = storages.includes(chosenStorage) ? chosenStorage : storages[0]
  const keep = Number(keepLast)
  const keepOk = action !== 'snapshot' || (Number.isInteger(keep) && keep >= 1 && keep <= 100)
  const ready = !!name && !!vm && days.size > 0 && (!isBackup || !!storage) && keepOk

  const toggleDay = (d: DayOfWeek) => {
    setDays(prev => {
      const next = new Set(prev)
      next.has(d) ? next.delete(d) : next.add(d)
      return next
    })
  }

  const handleSubmit = async () => {
    if (!ready || !vm) return
    setSaving(true)
    try {
      await onSave({
        name, cluster_id: clusterId, vmid: vm.vmid, node: vm.node, vm_type: vm.type as 'qemu' | 'lxc', action,
        snap_name: action === 'snapshot' ? snapName : undefined,
        keep_last: action === 'snapshot' ? keep : undefined,
        storage: isBackup ? storage : undefined,
        hour: parseInt(hour), minute: parseInt(minute),
        days: Array.from(days).sort() as DayOfWeek[],
        enabled: true,
      })
    } finally { setSaving(false) }
  }

  const inputCls = "w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500"
  const inputStyle = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }

  return (
    <div className="space-y-3">
      <LoadError message={vmsError ?? storagesError} />
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <label className="block text-xs text-gray-400 mb-1">Nom</label>
          <input value={name} onChange={e => setName(e.target.value)}
                 placeholder="ex: Backup nuit" className={inputCls} style={inputStyle} />
        </div>
        {!target && <>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Cluster</label>
          <select value={clusterId} onChange={e => setClusterId(e.target.value)}
                  className={inputCls} style={inputStyle}>
            {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">VM</label>
          <select value={vm?.vmid ?? ''} onChange={e => setChosenVm(Number(e.target.value))}
                  className={inputCls} style={inputStyle}>
            {vms.map(v => <option key={v.vmid} value={v.vmid}>{v.vmid} — {v.name} ({v.node})</option>)}
          </select>
        </div>
        </>}
        <div>
          <label className="block text-xs text-gray-400 mb-1">Action</label>
          <select value={action} onChange={e => setAction(e.target.value as ScheduleAction)}
                  className={inputCls} style={inputStyle}>
            {(Object.keys(ACTION_LABELS) as ScheduleAction[]).map(a => (
              <option key={a} value={a}>{ACTION_LABELS[a]}</option>
            ))}
          </select>
        </div>
        {action === 'snapshot' && (
          <div>
            <label className="block text-xs text-gray-400 mb-1">Début du nom (la date est ajoutée)</label>
            <input value={snapName} onChange={e => setSnapName(e.target.value)}
                   placeholder="auto" className={inputCls} style={inputStyle} />
          </div>
        )}
        {action === 'snapshot' && (
          <div>
            <label className="block text-xs text-gray-400 mb-1">Snapshots gardés (les plus anciens sont supprimés)</label>
            <input type="number" min="1" max="100" value={keepLast}
                   onChange={e => setKeepLast(e.target.value)}
                   className={inputCls} style={inputStyle} />
            {!keepOk && <p className="text-xs text-yellow-300 mt-1">De 1 à 100</p>}
          </div>
        )}
        {isBackup && (
          <div>
            <label className="block text-xs text-gray-400 mb-1">Stockage</label>
            <select value={storage ?? ''} onChange={e => setStorage(e.target.value)}
                    className={inputCls} style={inputStyle}>
              {storages.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
            {storageData && storages.length === 0 && (
              <p className="text-xs text-yellow-300 mt-1">Aucun stockage de sauvegarde disponible sur {vm?.node}</p>
            )}
          </div>
        )}
        <div>
          <label className="block text-xs text-gray-400 mb-1">Heure (du serveur)</label>
          <input type="number" min="0" max="23" value={hour}
                 onChange={e => setHour(e.target.value)}
                 className={inputCls} style={inputStyle} />
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Minute</label>
          <input type="number" min="0" max="59" value={minute}
                 onChange={e => setMinute(e.target.value)}
                 className={inputCls} style={inputStyle} />
        </div>
        <div className="col-span-2">
          <label className="block text-xs text-gray-400 mb-1">Jours</label>
          <div className="flex gap-1.5 flex-wrap">
            {ALL_DAYS.map(d => (
              <button
                key={d}
                type="button"
                onClick={() => toggleDay(d)}
                className={clsx(
                  'text-[11px] font-medium w-9 h-7 rounded transition-colors',
                  days.has(d)
                    ? 'bg-harmony-600 text-white'
                    : 'text-gray-500 hover:text-gray-300'
                )}
                style={!days.has(d) ? { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' } : {}}
              >
                {DAY_LABELS[d]}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setDays(new Set([1,2,3,4,5]))}
              className="text-[11px] text-harmony-400 hover:underline px-1"
            >Sem</button>
            <button
              type="button"
              onClick={() => setDays(new Set([0,6]))}
              className="text-[11px] text-harmony-400 hover:underline px-1"
            >WE</button>
            <button
              type="button"
              onClick={() => setDays(new Set(ALL_DAYS))}
              className="text-[11px] text-harmony-400 hover:underline px-1"
            >Tous</button>
          </div>
        </div>
      </div>
      <div className="flex gap-2 pt-1">
        <button
          onClick={handleSubmit}
          disabled={!ready || saving}
          className="btn-primary flex items-center gap-2 px-4 py-2 text-sm"
        >
          {saving ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
          Créer la tâche
        </button>
        <button
          onClick={onCancel}
          className="text-sm text-gray-400 hover:text-gray-200 px-4 py-2 rounded-lg transition-colors"
          style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
        >
          Annuler
        </button>
      </div>
    </div>
  )
}

// ── Card horaire ─────────────────────────────────────────────────────────────

function TimeGrid({ schedules }: { schedules: Schedule[] }) {
  // Affiche les tâches sur une grille 24h
  const hours = Array.from({ length: 24 }, (_, i) => i)
  const byHour: Record<number, Schedule[]> = {}
  schedules.forEach(s => {
    if (!byHour[s.hour]) byHour[s.hour] = []
    byHour[s.hour].push(s)
  })

  return (
    <div className="overflow-x-auto">
      <div className="flex gap-0.5 min-w-full" style={{ minWidth: 600 }}>
        {hours.map(h => (
          <div key={h} className="flex-1 min-w-0">
            <div className="text-center text-[10px] text-gray-600 mb-1">{String(h).padStart(2,'0')}</div>
            <div className="h-10 rounded relative" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              {(byHour[h] ?? []).map((s, i) => (
                <div
                  key={s.id}
                  title={`${s.name} — ${ACTION_LABELS[s.action]}`}
                  className={clsx(
                    'absolute top-0 left-0 right-0 h-full rounded',
                    s.enabled ? ACTION_COLORS[s.action].replace('text-','bg-').replace('-400','-900/60') : 'bg-gray-800/40'
                  )}
                  style={{ top: i * 2 }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Page principale ───────────────────────────────────────────────────────────

export function SchedulePanel({ target }: { target?: ScheduleTarget }) {
  const clusterId = target?.clusterId
  const vmid = target?.vmid
  const { clusters, addToast } = useAppStore(s => ({ clusters: s.clusters, addToast: s.addToast }))
  const [schedules, setSchedules] = useState<Schedule[]>([])
  const [loading,   setLoading]   = useState(true)
  const [showForm,  setShowForm]  = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [running,   setRunning]   = useState<string | null>(null)
  const [deleting,  setDeleting]  = useState<string | null>(null)
  const [expanded,  setExpanded]  = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const all = await listSchedules()
      setSchedules(clusterId ? all.filter(s => s.cluster_id === clusterId && s.vmid === vmid) : all)
      setError(null)
    } catch (e) {
      setSchedules([])
      setError(errorMessage(e))
    } finally { setLoading(false) }
  }, [clusterId, vmid])

  useEffect(() => { load() }, [load])

  // A task still running on Proxmox: fetch its result when it ends
  const waiting = schedules.some(s => s.last_status === 'running')
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => {
      listSchedules()
        .then(all => setSchedules(clusterId ? all.filter(s => s.cluster_id === clusterId && s.vmid === vmid) : all))
        .catch(() => {})  // the next round will try again; the list shown stays the last one read
    }, 10_000)
    return () => clearInterval(timer)
  }, [waiting, clusterId, vmid])

  const handleCreate = async (data: ScheduleCreate) => {
    try {
      const s = await createSchedule(data)
      setSchedules(prev => [s, ...prev])
      addToast(`Tâche "${s.name}" créée`, 'success')
      setShowForm(false)
    } catch (e: unknown) {
      addToast(`Échec : ${errorMessage(e)}`, 'error')
    }
  }

  const handleToggle = async (s: Schedule) => {
    try {
      const updated = await toggleSchedule(s.id)
      setSchedules(prev => prev.map(x => x.id === s.id ? updated : x))
    } catch (e) {
      addToast(`Tâche non modifiée : ${errorMessage(e)}`, 'error')
    }
  }

  const handleDelete = async (id: string) => {
    setDeleting(id)
    try {
      await deleteSchedule(id)
      setSchedules(prev => prev.filter(s => s.id !== id))
      addToast('Tâche supprimée', 'success')
    } catch (e) {
      addToast(`Tâche non supprimée : ${errorMessage(e)}`, 'error')
    } finally { setDeleting(null) }
  }

  const handleRun = async (s: Schedule) => {
    setRunning(s.id)
    try {
      await runScheduleNow(s.id)
      addToast(`"${s.name}" lancée sur Proxmox : le résultat s'affichera ici`, 'success')
      setTimeout(load, 1500)
    } catch (e) {
      load()
      addToast(`Tâche non exécutée : ${errorMessage(e)}`, 'error')
    } finally { setRunning(null) }
  }

  const enabledCount = schedules.filter(s => s.enabled).length

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-white flex items-center gap-2">
            <CalendarClock size={20} className="text-harmony-400" />
            Planificateur
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {enabledCount} tâche{enabledCount !== 1 ? 's' : ''} active{enabledCount !== 1 ? 's' : ''}
            {' '}· {schedules.length} au total
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={load} className="p-1.5 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-[#1a1a2e]">
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
          <button onClick={() => setShowForm(true)}
                  className="btn-primary flex items-center gap-1.5 px-3 py-1.5 text-sm">
            <Plus size={14} /> Nouvelle tâche
          </button>
        </div>
      </div>

      {/* Grille temporelle */}
      {!target && (
      <div className="card">
        <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Vue 24h</h2>
        <TimeGrid schedules={schedules.filter(s => s.enabled)} />
      </div>
      )}

      {/* Formulaire création */}
      {showForm && (
        <div className="card">
          <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Nouvelle tâche planifiée</h2>
          <ScheduleForm target={target} clusters={clusters} onSave={handleCreate} onCancel={() => setShowForm(false)} />
        </div>
      )}

      <LoadError message={error} />

      {/* Liste */}
      <div className="card space-y-2">
        <h2 className="text-sm font-semibold text-white mb-3">Tâches planifiées</h2>

        {loading ? (
          <div className="animate-pulse space-y-2">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="h-14 rounded" style={{ backgroundColor: '#1a1a2e' }} />
            ))}
          </div>
        ) : error ? null : schedules.length === 0 ? (
          <p className="text-center text-gray-500 py-8 text-sm">Aucune tâche planifiée</p>
        ) : (
          schedules.map(s => {
            const isExpanded = expanded === s.id
            return (
              <div key={s.id} className="rounded-lg overflow-hidden"
                   style={{ border: '1px solid #2a2a4a', opacity: s.enabled ? 1 : 0.55 }}>
                <div
                  className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-[#1a1a2e]/50"
                  style={{ backgroundColor: '#16162a' }}
                  onClick={() => setExpanded(isExpanded ? null : s.id)}
                >
                  {/* Heure */}
                  <div className="font-mono text-white text-sm w-12 flex-shrink-0">
                    {String(s.hour).padStart(2,'0')}:{String(s.minute).padStart(2,'0')}
                  </div>
                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-white truncate">{s.name}</span>
                      <span className={clsx('text-xs font-medium', ACTION_COLORS[s.action])}>
                        {ACTION_LABELS[s.action]}
                      </span>
                      <span className="text-xs text-gray-500 font-mono">#{s.vmid}</span>
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      {ALL_DAYS.map(d => (
                        <DayBadge key={d} day={d} active={s.days.includes(d as DayOfWeek)} />
                      ))}
                    </div>
                    {s.last_status === 'running' && <p className="text-xs text-blue-300 mt-1">En cours sur Proxmox…</p>}
                    {s.last_error && (
                      <p className={clsx('text-xs mt-1', s.last_status === 'unknown' ? 'text-yellow-300' : 'text-red-400')}>
                        {s.last_status === 'unknown' ? 'Résultat inconnu' : 'Dernier échec'} : {s.last_error}
                      </p>
                    )}
                  </div>
                  {/* Actions */}
                  <div className="flex items-center gap-1 flex-shrink-0" onClick={e => e.stopPropagation()}>
                    <button onClick={() => handleRun(s)} title="Exécuter maintenant"
                            disabled={running === s.id}
                            className="p-1 rounded text-gray-500 hover:text-emerald-400">
                      {running === s.id
                        ? <Loader2 size={13} className="animate-spin text-emerald-400" />
                        : <Play size={13} />
                      }
                    </button>
                    <button onClick={() => handleToggle(s)} title={s.enabled ? 'Désactiver' : 'Activer'}
                            className="p-1 rounded text-gray-500">
                      {s.enabled
                        ? <ToggleRight size={18} className="text-harmony-400" />
                        : <ToggleLeft size={18} />
                      }
                    </button>
                    <button onClick={() => handleDelete(s.id)} title="Supprimer"
                            disabled={deleting === s.id}
                            className="p-1 rounded text-gray-500 hover:text-red-400">
                      {deleting === s.id
                        ? <Loader2 size={13} className="animate-spin" />
                        : <Trash2 size={13} />
                      }
                    </button>
                    {isExpanded ? <ChevronUp size={13} className="text-gray-500" /> : <ChevronDown size={13} className="text-gray-500" />}
                  </div>
                </div>

                {/* Détail expandable */}
                {isExpanded && (
                  <div className="px-4 py-3 text-xs text-gray-400 space-y-1"
                       style={{ backgroundColor: '#12121f', borderTop: '1px solid #2a2a4a' }}>
                    <div className="grid grid-cols-2 gap-x-8 gap-y-1">
                      <span>Cluster : <span className="text-gray-300">{s.cluster_id}</span></span>
                      <span>Nœud : <span className="text-gray-300 font-mono">{s.node}</span></span>
                      <span>Type : <span className="text-gray-300">{s.vm_type.toUpperCase()}</span></span>
                      <span>VMID : <span className="text-gray-300 font-mono">{s.vmid}</span></span>
                      {s.storage && <span>Stockage : <span className="text-gray-300 font-mono">{s.storage}</span></span>}
                      {s.snap_name && <span>Nom snap : <span className="text-gray-300 font-mono">{s.snap_name}</span></span>}
                      {s.action === 'snapshot' && (
                        <span>Snapshots gardés : <span className="text-gray-300">{s.keep_last ?? 'tous (aucune limite)'}</span></span>
                      )}
                      <span>Dernier lancement : <span className="text-gray-300">{fmtDate(s.last_run)}</span>
                        {s.last_status === 'ok' && <span className="text-emerald-400"> · réussi</span>}</span>
                    </div>
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
