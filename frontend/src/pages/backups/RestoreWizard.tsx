import { useCallback, useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { ArchiveRestore, AlertTriangle, HardDrive } from '../../components/ui/icon'
import { Header } from '../../components/layout/Header'
import { TaskProgress } from '../../components/ui/TaskProgress'
import { errorMessage } from '../../api/errors'
import { getRestorableBackups, getRestoreTargets, startRestore } from '../../api/backups/restore'
import type { RestorableBackup, RestoreTargets } from '../../api/backups/restore'
import { useTask } from '../../hooks/useTask'
import { useAppStore } from '../../store/appStore'

const CARD = { backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }
const INPUT = { backgroundColor: 'var(--bg)', border: '1px solid var(--line)' }
const FIELD = 'field w-full'

const fmtDate = (iso: string) => new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
const fmtSize = (bytes: number) => `${(bytes / 1e9).toFixed(1)} Go`
const label = (b: RestorableBackup) => b.vm_name || `VM ${b.vmid}`

/** Optional starting point, given by the backup pages. */
interface From { clusterId?: string; volid?: string }

export default function RestoreWizard() {
  const { clusters, selectedCluster } = useAppStore()
  const from = (useLocation().state ?? {}) as From
  const [clusterId, setClusterId] = useState(from.clusterId ?? selectedCluster ?? clusters[0]?.id ?? '')

  const [backups, setBackups] = useState<RestorableBackup[]>([])
  const [targets, setTargets] = useState<RestoreTargets | null>(null)
  const [errors, setErrors] = useState<string[]>([])
  const [loadError, setLoadError] = useState('')
  const [loading, setLoading] = useState(false)

  const [selected, setSelected] = useState<RestorableBackup | null>(null)
  const [vmid, setVmid] = useState('')
  const [node, setNode] = useState('')
  const [storage, setStorage] = useState('')
  const [start, setStart] = useState(false)
  const [overwrite, setOverwrite] = useState(false)
  const { task, run, reset } = useTask()

  const load = useCallback(async () => {
    setSelected(null)
    setBackups([])
    setTargets(null)
    setErrors([])
    setLoadError('')
    if (!clusterId) return
    setLoading(true)
    try {
      const [list, where] = await Promise.all([getRestorableBackups(clusterId), getRestoreTargets(clusterId)])
      setBackups(list.backups)
      setErrors(list.errors)
      setTargets(where)
    } catch (e) {
      setLoadError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [clusterId])

  useEffect(() => { load() }, [load])

  const choose = (b: RestorableBackup) => {
    setSelected(b)
    setVmid(String(b.vmid))
    setNode(b.node)
    setStorage('')
    setOverwrite(false)
  }

  // Coming from a backup page: that backup is already chosen
  useEffect(() => {
    const wanted = backups.find(b => b.volid === from.volid && b.vm_type)
    if (wanted) choose(wanted)
  }, [backups, from.volid])

  // A local archive can only be restored on the node that holds it
  const nodes = (targets?.nodes ?? []).filter(n => selected?.shared || n.node === selected?.node)
  const needed = selected?.vm_type === 'lxc' ? 'rootdir' : 'images'
  const storages = (nodes.find(n => n.node === node)?.storages ?? []).filter(s => s.content.split(',').includes(needed))
  const existing = targets?.vms.find(v => v.vmid === Number(vmid))
  const validVmid = /^\d+$/.test(vmid) && Number(vmid) >= 100
  const ready = validVmid && !!node && !!storage && (!existing || (overwrite && existing.status !== 'running'))

  const execute = () => {
    if (!selected || !ready) return
    run(clusterId, () => startRestore({
      cluster_id: clusterId, volid: selected.volid, vmid: Number(vmid), node, storage, start,
      overwrite: !!existing && overwrite,
    }))
  }

  const again = () => { reset(); load() }
  const ended = task.phase === 'done' || task.phase === 'failed' || task.phase === 'unknown'

  return (
    <div className="flex flex-col h-full">
      <Header title="Restaurer une sauvegarde" loading={loading} onRefresh={task.phase === 'idle' ? load : undefined} />
      <div className="px-4 md:px-6 pt-4 pb-16 flex-1 overflow-auto">
        <div className="space-y-4">
          {task.phase !== 'idle' ? (
            <div className="rounded-xl p-4" style={CARD}>
              <TaskProgress task={task} name="La restauration" />
              {ended && (
                <div className="flex justify-center gap-3">
                  {task.phase === 'failed' && <button onClick={reset} className="px-4 py-2 rounded-lg text-sm text-gray-300" style={INPUT}>Modifier</button>}
                  <button onClick={again} className="btn bp">Nouvelle restauration</button>
                </div>
              )}
            </div>
          ) : (
            <>
              <select value={clusterId} onChange={e => setClusterId(e.target.value)} className={FIELD} aria-label="Cluster">
                {!clusters.length && <option value="">Aucun cluster</option>}
                {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>

              {loadError && <p className="rounded-xl p-4 text-sm text-red-300" style={CARD}>Impossible de lire les sauvegardes : {loadError}</p>}
              {errors.length > 0 && (
                <div className="rounded-xl p-4 text-xs text-yellow-300" style={CARD}>
                  La liste est incomplète : {errors.join(' ; ')}
                </div>
              )}
              {loading && <p className="text-sm text-gray-500 text-center py-6">Lecture des sauvegardes…</p>}
              {!loading && !loadError && backups.length === 0 && (
                <p className="text-sm text-gray-500 text-center py-6">Aucune sauvegarde disponible</p>
              )}

              {!selected && backups.map(b => (
                <button key={b.volid} onClick={() => choose(b)} disabled={!b.vm_type}
                  className="w-full text-left rounded-xl p-4 flex items-center gap-3 disabled:opacity-40" style={CARD}>
                  <HardDrive size={16} className="text-harmony-400 flex-shrink-0" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium text-white">{label(b)} <span className="text-gray-500 font-normal">#{b.vmid}</span></span>
                    <span className="block text-xs text-gray-500 font-mono truncate">{b.volid}</span>
                  </span>
                  <span className="text-xs text-gray-400 text-right">{fmtDate(b.created_at)}<br />{fmtSize(b.size_bytes)} · {b.node}</span>
                </button>
              ))}

              {selected && (
                <div className="rounded-xl p-5 space-y-4" style={CARD}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white">{label(selected)}, {fmtDate(selected.created_at)}</p>
                      <p className="text-xs text-gray-500 font-mono truncate">{selected.volid}</p>
                    </div>
                    <button onClick={() => setSelected(null)} className="text-xs text-harmony-400 flex-shrink-0">Changer</button>
                  </div>

                  <div className="grid grid-cols-3 gap-4">
                    <label className="text-xs text-gray-400">VMID cible
                      <input value={vmid} onChange={e => { setVmid(e.target.value.trim()); setOverwrite(false) }} className={FIELD} />
                    </label>
                    <label className="text-xs text-gray-400">Nœud cible
                      <select value={node} onChange={e => { setNode(e.target.value); setStorage('') }} className={FIELD}>
                        {nodes.map(n => <option key={n.node} value={n.node}>{n.node}</option>)}
                      </select>
                    </label>
                    <label className="text-xs text-gray-400">Stockage cible
                      <select value={storage} onChange={e => setStorage(e.target.value)} className={FIELD}>
                        <option value="">Choisir…</option>
                        {storages.map(s => <option key={s.storage} value={s.storage}>{s.storage}</option>)}
                      </select>
                    </label>
                  </div>
                  {!validVmid && <p className="text-xs text-red-300">Le VMID doit être un nombre, 100 au minimum.</p>}

                  <label className="flex items-center gap-2 text-sm text-gray-300">
                    <input type="checkbox" checked={start} onChange={e => setStart(e.target.checked)} /> Démarrer après la restauration
                  </label>

                  {existing && (
                    <div className="rounded-lg p-3 flex gap-3" style={{ backgroundColor: 'color-mix(in srgb, var(--err) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--err) 33%, transparent)' }}>
                      <AlertTriangle size={16} className="text-red-400 flex-shrink-0 mt-0.5" />
                      {existing.status === 'running' ? (
                        <p className="text-xs text-red-300">« {existing.name} » (#{existing.vmid}) est allumée : arrêtez-la avant de l'écraser, ou choisissez un autre VMID.</p>
                      ) : (
                        <label className="text-xs text-red-300 flex items-center gap-2">
                          <input type="checkbox" checked={overwrite} onChange={e => setOverwrite(e.target.checked)} />
                          Écraser définitivement « {existing.name} » (#{existing.vmid}) et ses disques
                        </label>
                      )}
                    </div>
                  )}

                  <button onClick={execute} disabled={!ready}
                    className="btn bd">
                    <ArchiveRestore size={14} /> Lancer la restauration
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
