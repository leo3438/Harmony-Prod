import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import {
  X, HardDrive, RotateCcw, Trash2, Plus, Loader2,
  Clock, AlertTriangle, Archive, Database
} from 'lucide-react'
import { useAppStore } from '../../store/appStore'
import {
  listBackups, listBackupStorages, createBackup, restoreBackup, deleteBackup
} from '../../api/backups'
import type { Backup, BackupStorage } from '../../api/backups'
import type { Vm } from '../../api/types'
import clsx from 'clsx'
import { format, fromUnixTime } from 'date-fns'
import { fr } from 'date-fns/locale'

// ── Données démo ──────────────────────────────────────────────────────────────

const DEMO_STORAGES: BackupStorage[] = [
  { storage: 'local', type: 'dir', active: 1, avail: 50 * 1024 ** 3, total: 100 * 1024 ** 3 },
  { storage: 'backup-nfs', type: 'nfs', active: 1, avail: 500 * 1024 ** 3, total: 1024 ** 4 },
]

const DEMO_BACKUPS: Backup[] = [
  {
    volid: 'local:backup/vzdump-qemu-100-2024_01_15-02_00_01.zst',
    ctime: Date.now() / 1000 - 86400,
    size: 2.1 * 1024 ** 3,
    format: 'vma.zst',
    notes: 'Backup automatique nuit',
    _storage: 'local',
  },
  {
    volid: 'local:backup/vzdump-qemu-100-2024_01_08-02_00_01.zst',
    ctime: Date.now() / 1000 - 86400 * 8,
    size: 1.9 * 1024 ** 3,
    format: 'vma.zst',
    _storage: 'local',
  },
  {
    volid: 'backup-nfs:backup/vzdump-qemu-100-2024_01_01-02_00_01.zst',
    ctime: Date.now() / 1000 - 86400 * 15,
    size: 1.8 * 1024 ** 3,
    format: 'vma.zst',
    notes: 'Backup fin de mois',
    _storage: 'backup-nfs',
  },
]

// ── Utilitaires ───────────────────────────────────────────────────────────────

function fmtSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} Go`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} Mo`
  return `${(bytes / 1024).toFixed(0)} Ko`
}

function backupFilename(volid: string): string {
  return volid.split('/').pop() ?? volid
}

// ── Composant principal ───────────────────────────────────────────────────────

interface Props {
  vm: Vm
  onClose: () => void
}

export function BackupDrawer({ vm, onClose }: Props) {
  const addToast = useAppStore(s => s.addToast)
  const [backups,  setBackups]   = useState<Backup[]>([])
  const [storages, setStorages]  = useState<BackupStorage[]>([])
  const [loading,  setLoading]   = useState(true)

  // Formulaire creation
  const [storage,   setStorage]  = useState('')
  const [compress,  setCompress] = useState<'zstd' | 'gzip' | 'lzo' | '0'>('zstd')
  const [mode,      setMode]     = useState<'snapshot' | 'suspend' | 'stop'>('snapshot')
  const [notes,     setNotes]    = useState('')
  const [creating,  setCreating] = useState(false)

  // Actions
  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [confirmRestore, setConfirmRestore] = useState<string | null>(null)
  const [restoreStorage, setRestoreStorage] = useState('')

  // ── Chargement ──────────────────────────────────────────────────────────────

  const reload = () => {
    setLoading(true)
    Promise.all([
      listBackupStorages(vm.cluster_id, vm.node).catch(() => DEMO_STORAGES),
      listBackups(vm.cluster_id, vm.type as 'qemu' | 'lxc', vm.vmid, vm.node).catch(() => DEMO_BACKUPS),
    ]).then(([sts, bks]) => {
      setStorages(sts)
      setBackups(bks)
      if (sts.length > 0 && !storage) setStorage(sts[0].storage)
      if (sts.length > 0 && !restoreStorage) setRestoreStorage(sts[0].storage)
    }).finally(() => setLoading(false))
  }

  useEffect(() => { reload() }, [vm.vmid])

  // ── Création ────────────────────────────────────────────────────────────────

  const handleCreate = async () => {
    if (!storage) return
    setCreating(true)
    try {
      await createBackup(vm.cluster_id, vm.type as 'qemu' | 'lxc', vm.vmid, {
        node: vm.node, storage, compress, mode, notes,
      })
      addToast(`Backup de ${vm.name} lance`, 'success')
      setNotes('')
      reload()
    } catch (e: unknown) {
      addToast(`Echec backup: ${e instanceof Error ? e.message : e}`, 'error')
    } finally {
      setCreating(false)
    }
  }

  // ── Restauration ────────────────────────────────────────────────────────────

  const handleRestore = async (volid: string) => {
    setActionLoading(volid)
    setConfirmRestore(null)
    try {
      await restoreBackup(vm.cluster_id, vm.type as 'qemu' | 'lxc', vm.vmid, {
        node: vm.node, volid, storage: restoreStorage,
      })
      addToast(`Restauration de ${vm.name} lancee`, 'success')
    } catch (e: unknown) {
      addToast(`Echec restauration: ${e instanceof Error ? e.message : e}`, 'error')
    } finally {
      setActionLoading(null)
    }
  }

  // ── Suppression ─────────────────────────────────────────────────────────────

  const handleDelete = async (volid: string) => {
    setActionLoading(volid)
    setConfirmDelete(null)
    try {
      await deleteBackup(vm.cluster_id, vm.node, volid)
      addToast(`Backup supprime`, 'success')
      setBackups(b => b.filter(x => x.volid !== volid))
    } catch (e: unknown) {
      addToast(`Echec suppression: ${e instanceof Error ? e.message : e}`, 'error')
    } finally {
      setActionLoading(null)
    }
  }

  // ── Rendu ────────────────────────────────────────────────────────────────────

  const fmtDate = (ts?: number) =>
    ts ? format(fromUnixTime(ts), 'dd MMM yyyy HH:mm', { locale: fr }) : '-'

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
        style={{ width: '460px', backgroundColor: '#0f0f1a', borderLeft: '1px solid #2a2a4a' }}
      >
        {/* Header */}
        <div className="flex items-start justify-between px-5 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
          <div>
            <div className="flex items-center gap-2">
              <HardDrive size={16} className="text-harmony-400" />
              <h2 className="font-semibold text-white text-sm">Backups</h2>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              {vm.name} <span className="text-gray-600">·</span> #{vm.vmid}
              <span className="text-gray-600"> · </span>{vm.node}
              <span className="text-gray-600"> · </span>
              <span className={clsx('font-mono', vm.type === 'qemu' ? 'text-blue-400' : 'text-harmony-400')}>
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

          {/* Liste des backups */}
          <section>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Backups existants
              </h3>
              {!loading && (
                <span className="text-xs text-gray-600">{backups.length}</span>
              )}
            </div>

            {loading ? (
              <div className="flex items-center gap-2 text-gray-500 text-sm py-4">
                <Loader2 size={14} className="animate-spin" />
                Chargement...
              </div>
            ) : backups.length === 0 ? (
              <p className="text-sm text-gray-500 py-4 text-center">
                Aucun backup pour cette VM
              </p>
            ) : (
              <div className="space-y-2">
                {backups.map(bk => {
                  const isActing    = actionLoading === bk.volid
                  const isDeleting  = confirmDelete === bk.volid
                  const isRestoring = confirmRestore === bk.volid
                  const filename    = backupFilename(bk.volid)
                  return (
                    <div
                      key={bk.volid}
                      className="rounded-lg px-4 py-3 space-y-2"
                      style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-mono text-gray-300 truncate" title={filename}>
                            {filename}
                          </p>
                          {bk.notes && (
                            <p className="text-xs text-gray-400 mt-0.5 truncate">{bk.notes}</p>
                          )}
                          <div className="flex items-center gap-3 mt-1.5 flex-wrap">
                            <span className="flex items-center gap-1 text-[11px] text-gray-500">
                              <Clock size={10} />
                              {fmtDate(bk.ctime)}
                            </span>
                            <span className="flex items-center gap-1 text-[11px] text-gray-500">
                              <Archive size={10} />
                              {fmtSize(bk.size)}
                            </span>
                            {bk._storage && (
                              <span className="flex items-center gap-1 text-[11px] text-harmony-500">
                                <Database size={10} />
                                {bk._storage}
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
                                onClick={() => setConfirmRestore(bk.volid)}
                                title="Restaurer ce backup"
                                className="p-1.5 rounded text-yellow-400 hover:text-yellow-300 hover:bg-yellow-900/20 transition-colors"
                              >
                                <RotateCcw size={13} />
                              </button>
                              <button
                                onClick={() => setConfirmDelete(bk.volid)}
                                title="Supprimer ce backup"
                                className="p-1.5 rounded text-red-400 hover:text-red-300 hover:bg-red-900/20 transition-colors"
                              >
                                <Trash2 size={13} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Confirmation restauration */}
                      {isRestoring && (
                        <div className="rounded-lg px-3 py-2 space-y-2"
                             style={{ backgroundColor: 'rgba(120,53,15,0.3)', border: '1px solid #92400e' }}>
                          <div className="flex items-center gap-2">
                            <AlertTriangle size={13} className="text-yellow-400 flex-shrink-0" />
                            <span className="text-xs text-yellow-300 flex-1">
                              Restaurer ecrasera la VM. Choisir le storage cible :
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <select
                              value={restoreStorage}
                              onChange={e => setRestoreStorage(e.target.value)}
                              className="flex-1 text-xs rounded px-2 py-1 text-gray-200 focus:outline-none"
                              style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
                            >
                              {storages.map(s => (
                                <option key={s.storage} value={s.storage}>{s.storage}</option>
                              ))}
                            </select>
                            <button
                              onClick={() => handleRestore(bk.volid)}
                              className="text-xs text-yellow-400 hover:text-yellow-300 font-medium px-2"
                            >
                              Confirmer
                            </button>
                            <button
                              onClick={() => setConfirmRestore(null)}
                              className="text-xs text-gray-500 hover:text-gray-300"
                            >
                              Annuler
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Confirmation suppression */}
                      {isDeleting && (
                        <div className="rounded-lg px-3 py-2 flex items-center gap-3"
                             style={{ backgroundColor: 'rgba(127,29,29,0.3)', border: '1px solid #991b1b' }}>
                          <AlertTriangle size={13} className="text-red-400 flex-shrink-0" />
                          <span className="text-xs text-red-300 flex-1">Supprimer definitivement ?</span>
                          <button
                            onClick={() => handleDelete(bk.volid)}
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

          {/* Separateur */}
          <div style={{ borderTop: '1px solid #2a2a4a' }} />

          {/* Formulaire creation */}
          <section>
            <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
              Lancer un backup
            </h3>

            <div className="space-y-3">
              {/* Storage */}
              <div>
                <label className="block text-xs text-gray-400 mb-1">Storage destination</label>
                {storages.length === 0 ? (
                  <p className="text-xs text-gray-500">Aucun storage backup disponible</p>
                ) : (
                  <select
                    value={storage}
                    onChange={e => setStorage(e.target.value)}
                    className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500"
                    style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
                  >
                    {storages.map(s => (
                      <option key={s.storage} value={s.storage}>
                        {s.storage}
                        {s.avail != null ? ` — ${fmtSize(s.avail)} libres` : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Compression + Mode */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-gray-400 mb-1">Compression</label>
                  <select
                    value={compress}
                    onChange={e => setCompress(e.target.value as typeof compress)}
                    className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500"
                    style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
                  >
                    <option value="zstd">zstd (rapide)</option>
                    <option value="gzip">gzip</option>
                    <option value="lzo">lzo</option>
                    <option value="0">Aucune</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-gray-400 mb-1">Mode</label>
                  <select
                    value={mode}
                    onChange={e => setMode(e.target.value as typeof mode)}
                    className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500"
                    style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
                  >
                    <option value="snapshot">snapshot</option>
                    {vm.type === 'qemu' && <option value="suspend">suspend</option>}
                    <option value="stop">stop</option>
                  </select>
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs text-gray-400 mb-1">Notes (optionnel)</label>
                <input
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder="ex: Avant mise a jour kernel"
                  className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500"
                  style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
                />
              </div>

              {/* Mode snapshot info */}
              {mode === 'snapshot' && (
                <p className="text-xs text-gray-500">
                  Le mode <span className="text-gray-400 font-mono">snapshot</span> conserve la VM en marche pendant le backup.
                </p>
              )}

              <button
                onClick={handleCreate}
                disabled={!storage || creating}
                className="btn-primary w-full flex items-center justify-center gap-2 mt-1"
              >
                {creating
                  ? <><Loader2 size={14} className="animate-spin" /> Backup en cours...</>
                  : <><Plus size={14} /> Lancer le backup</>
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
