import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import {
  X, Camera, RotateCcw, Trash2, Plus, Loader2,
  ChevronRight, MemoryStick, Clock, AlertTriangle
} from 'lucide-react'
import { useAppStore } from '../../store/appStore'
import {
  listSnapshots, createSnapshot, rollbackSnapshot, deleteSnapshot
} from '../../api/snapshots'
import type { Snapshot } from '../../api/snapshots'
import type { Vm } from '../../api/types'
import clsx from 'clsx'
import { format, fromUnixTime } from 'date-fns'
import { fr } from 'date-fns/locale'

// ── Données démo ──────────────────────────────────────────────────────────────

const DEMO_SNAPSHOTS: Snapshot[] = [
  { name: 'snap-avant-migration', description: 'Avant migration vers pve-dev', snaptime: Date.now() / 1000 - 86400 * 2, vmstate: 0 },
  { name: 'snap-clean-install',   description: 'Installation propre validée',  snaptime: Date.now() / 1000 - 86400 * 7, vmstate: 1 },
  { name: 'snap-v1-2-0',         description: 'Version 1.2.0 en production',  snaptime: Date.now() / 1000 - 86400 * 14, vmstate: 0 },
]

// ── Validation du nom de snapshot ─────────────────────────────────────────────

const SNAP_NAME_RE = /^[A-Za-z0-9_-]{1,40}$/

// ── Composant principal ───────────────────────────────────────────────────────

interface Props {
  vm: Vm
  onClose: () => void
}

export function SnapshotDrawer({ vm, onClose }: Props) {
  const addToast = useAppStore(s => s.addToast)
  const [snapshots, setSnapshots] = useState<Snapshot[]>([])
  const [loading, setLoading]     = useState(true)

  // Formulaire création
  const [name, setName]         = useState('')
  const [desc, setDesc]         = useState('')
  const [vmstate, setVmstate]   = useState(false)
  const [creating, setCreating] = useState(false)
  const [nameError, setNameError] = useState('')

  // Action en cours (rollback / delete) par snapname
  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)

  // ── Chargement ──────────────────────────────────────────────────────────────

  const reload = () => {
    setLoading(true)
    listSnapshots(vm.cluster_id, vm.type as 'qemu' | 'lxc', vm.vmid, vm.node)
      .then(setSnapshots)
      .catch(() => setSnapshots(DEMO_SNAPSHOTS))
      .finally(() => setLoading(false))
  }

  useEffect(() => { reload() }, [vm.vmid])

  // ── Création ────────────────────────────────────────────────────────────────

  const handleCreate = async () => {
    if (!SNAP_NAME_RE.test(name)) {
      setNameError('Lettres, chiffres, - _ uniquement (max 40 caractères)')
      return
    }
    setNameError('')
    setCreating(true)
    try {
      await createSnapshot(vm.cluster_id, vm.type as 'qemu' | 'lxc', vm.vmid, {
        node: vm.node, snapname: name, description: desc, vmstate,
      })
      addToast(`Snapshot "${name}" créé`, 'success')
      setName(''); setDesc(''); setVmstate(false)
      reload()
    } catch (e: unknown) {
      addToast(`Échec création snapshot: ${e instanceof Error ? e.message : e}`, 'error')
    } finally {
      setCreating(false)
    }
  }

  // ── Rollback ────────────────────────────────────────────────────────────────

  const handleRollback = async (snapname: string) => {
    setActionLoading(snapname)
    try {
      await rollbackSnapshot(vm.cluster_id, vm.type as 'qemu' | 'lxc', vm.vmid, snapname, vm.node)
      addToast(`Restauration vers "${snapname}" lancée`, 'success')
    } catch (e: unknown) {
      addToast(`Échec rollback: ${e instanceof Error ? e.message : e}`, 'error')
    } finally {
      setActionLoading(null)
    }
  }

  // ── Suppression ─────────────────────────────────────────────────────────────

  const handleDelete = async (snapname: string) => {
    setActionLoading(snapname)
    setConfirmDelete(null)
    try {
      await deleteSnapshot(vm.cluster_id, vm.type as 'qemu' | 'lxc', vm.vmid, snapname, vm.node)
      addToast(`Snapshot "${snapname}" supprimé`, 'success')
      setSnapshots(s => s.filter(x => x.name !== snapname))
    } catch (e: unknown) {
      addToast(`Échec suppression: ${e instanceof Error ? e.message : e}`, 'error')
    } finally {
      setActionLoading(null)
    }
  }

  // ── Rendu ────────────────────────────────────────────────────────────────────

  const fmtDate = (ts?: number) =>
    ts ? format(fromUnixTime(ts), 'dd MMM yyyy HH:mm', { locale: fr }) : '—'

  return createPortal(
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40"
        style={{ backgroundColor: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(2px)' }}
        onClick={onClose}
      />

      {/* Drawer */}
      <div
        className="fixed right-0 top-0 h-full z-50 flex flex-col"
        style={{
          width: '420px',
          backgroundColor: '#0f0f1a',
          borderLeft: '1px solid #2a2a4a',
        }}
      >
        {/* Header */}
        <div className="flex items-start justify-between px-5 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
          <div>
            <div className="flex items-center gap-2">
              <Camera size={16} className="text-harmony-400" />
              <h2 className="font-semibold text-white text-sm">Snapshots</h2>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              {vm.name} <span className="text-gray-600">·</span> #{vm.vmid}
              <span className="text-gray-600"> · </span>{vm.node}
              <span className="text-gray-600"> · </span>
              <span className={clsx(
                'font-mono',
                vm.type === 'qemu' ? 'text-blue-400' : 'text-harmony-400'
              )}>
                {vm.type === 'qemu' ? 'VM' : 'LXC'}
              </span>
            </p>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-300 p-1 rounded">
            <X size={18} />
          </button>
        </div>

        {/* Corps — scrollable */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">

          {/* Liste des snapshots */}
          <section>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Snapshots existants
              </h3>
              {!loading && (
                <span className="text-xs text-gray-600">{snapshots.length}</span>
              )}
            </div>

            {loading ? (
              <div className="flex items-center gap-2 text-gray-500 text-sm py-4">
                <Loader2 size={14} className="animate-spin" />
                Chargement…
              </div>
            ) : snapshots.length === 0 ? (
              <p className="text-sm text-gray-500 py-4 text-center">
                Aucun snapshot pour cette VM
              </p>
            ) : (
              <div className="space-y-2">
                {snapshots.map(snap => {
                  const isActing = actionLoading === snap.name
                  const isConfirming = confirmDelete === snap.name
                  return (
                    <div
                      key={snap.name}
                      className="rounded-lg px-4 py-3 space-y-2"
                      style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-white truncate font-mono">
                            {snap.name}
                          </p>
                          {snap.description && (
                            <p className="text-xs text-gray-400 mt-0.5 truncate">{snap.description}</p>
                          )}
                          <div className="flex items-center gap-3 mt-1.5">
                            <span className="flex items-center gap-1 text-[11px] text-gray-500">
                              <Clock size={10} />
                              {fmtDate(snap.snaptime)}
                            </span>
                            {snap.vmstate === 1 && (
                              <span className="flex items-center gap-1 text-[11px] text-blue-400">
                                <MemoryStick size={10} />
                                RAM incluse
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Boutons action */}
                        <div className="flex items-center gap-1 flex-shrink-0">
                          {isActing ? (
                            <Loader2 size={14} className="animate-spin text-harmony-400 mx-1" />
                          ) : (
                            <>
                              <button
                                onClick={() => handleRollback(snap.name)}
                                title="Restaurer ce snapshot"
                                className="p-1.5 rounded text-yellow-400 hover:text-yellow-300 hover:bg-yellow-900/20 transition-colors"
                              >
                                <RotateCcw size={13} />
                              </button>
                              <button
                                onClick={() => setConfirmDelete(snap.name)}
                                title="Supprimer ce snapshot"
                                className="p-1.5 rounded text-red-400 hover:text-red-300 hover:bg-red-900/20 transition-colors"
                              >
                                <Trash2 size={13} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Confirmation suppression */}
                      {isConfirming && (
                        <div className="rounded-lg px-3 py-2 flex items-center gap-3"
                             style={{ backgroundColor: 'rgba(127,29,29,0.3)', border: '1px solid #991b1b' }}>
                          <AlertTriangle size={13} className="text-red-400 flex-shrink-0" />
                          <span className="text-xs text-red-300 flex-1">Supprimer définitivement ?</span>
                          <button
                            onClick={() => handleDelete(snap.name)}
                            className="text-xs text-red-400 hover:text-red-300 font-medium"
                          >
                            Confirmer
                          </button>
                          <button
                            onClick={() => setConfirmDelete(null)}
                            className="text-xs text-gray-500 hover:text-gray-300"
                          >
                            Annuler
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </section>

          {/* Séparateur */}
          <div style={{ borderTop: '1px solid #2a2a4a' }} />

          {/* Formulaire création */}
          <section>
            <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
              Créer un snapshot
            </h3>

            <div className="space-y-3">
              <div>
                <label className="block text-xs text-gray-400 mb-1">
                  Nom <span className="text-gray-600">(lettres, chiffres, - _)</span>
                </label>
                <input
                  value={name}
                  onChange={e => { setName(e.target.value); setNameError('') }}
                  placeholder="ex: snap-avant-mise-a-jour"
                  className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500"
                  style={{ backgroundColor: '#1a1a2e', border: `1px solid ${nameError ? '#991b1b' : '#2a2a4a'}` }}
                />
                {nameError && (
                  <p className="text-xs text-red-400 mt-1">{nameError}</p>
                )}
              </div>

              <div>
                <label className="block text-xs text-gray-400 mb-1">Description (optionnel)</label>
                <input
                  value={desc}
                  onChange={e => setDesc(e.target.value)}
                  placeholder="ex: Avant migration vers cluster dev"
                  className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500"
                  style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
                />
              </div>

              {/* Option vmstate QEMU uniquement */}
              {vm.type === 'qemu' && (
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={vmstate}
                    onChange={e => setVmstate(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-harmony-500"
                  />
                  <div>
                    <p className="text-sm text-white font-medium">Inclure l'état RAM</p>
                    <p className="text-xs text-gray-500">Snapshot avec état mémoire (VM reste allumée à la restauration)</p>
                  </div>
                </label>
              )}

              <button
                onClick={handleCreate}
                disabled={!name || creating}
                className="btn-primary w-full flex items-center justify-center gap-2 mt-1"
              >
                {creating
                  ? <><Loader2 size={14} className="animate-spin" /> Création en cours…</>
                  : <><Plus size={14} /> Créer le snapshot</>
                }
              </button>
            </div>
          </section>
        </div>
      </div>
    </>,
    document.body
  )
}
