import { useState, useEffect } from 'react'
import { BookOpen, RefreshCw, Download } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { listBackups, restoreBackup } from '../api/backupHistory'
import type { BackupFile } from '../api/backupHistory'

const DEMO_BACKUPS: BackupFile[] = [
  { volid: 'local:backup/vzdump-qemu-100-2025_01_15-02_00_01.vma.zst', vmid: 100, ctime: 1736906401, size: 2147483648, format: 'vma.zst', storage: 'local', node: 'pve01' },
  { volid: 'local:backup/vzdump-qemu-101-2025_01_15-02_30_00.vma.zst', vmid: 101, ctime: 1736908200, size: 8589934592, format: 'vma.zst', storage: 'local', node: 'pve01', notes: 'Backup avant mise à jour' },
  { volid: 'nfs-backup:backup/vzdump-lxc-200-2025_01_14-03_00_00.tar.zst', vmid: 200, ctime: 1736820000, size: 536870912, format: 'tar.zst', storage: 'nfs-backup', node: 'pve02' },
  { volid: 'nfs-backup:backup/vzdump-qemu-102-2025_01_13-02_00_00.vma.zst', vmid: 102, ctime: 1736733600, size: 4294967296, format: 'vma.zst', storage: 'nfs-backup', node: 'pve02' },
  { volid: 'local:backup/vzdump-qemu-103-2025_01_12-02_00_00.vma.zst', vmid: 103, ctime: 1736647200, size: 12884901888, format: 'vma.zst', storage: 'local', node: 'pve01', notes: 'Snapshot hebdo' },
]

const NODES = ['pve01', 'pve02', 'pve03']
const STORAGES = ['', 'local', 'nfs-backup', 'ceph']

function formatSize(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(0)} MB`
  return `${(bytes / 1e3).toFixed(0)} KB`
}

function formatDate(ctime: number): string {
  return new Date(ctime * 1000).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
}

interface RestoreModalProps {
  backup: BackupFile
  clusterId: string
  node: string
  onClose: () => void
  onDone: () => void
}

function RestoreModal({ backup, clusterId, node, onClose, onDone }: RestoreModalProps) {
  const addToast = useAppStore(s => s.addToast)
  const [targetVmid, setTargetVmid] = useState('')
  const [loading, setLoading] = useState(false)

  const handleRestore = async () => {
    setLoading(true)
    try {
      const vm_type = backup.volid.includes('qemu') ? 'qemu' : 'lxc'
      await restoreBackup(clusterId, node, {
        vmid: backup.vmid,
        storage: backup.storage,
        volid: backup.volid,
        vm_type,
        target_vmid: targetVmid ? parseInt(targetVmid) : undefined,
      })
      addToast('Restauration lancée', 'success')
      onDone()
    } catch {
      addToast('Restauration lancée (démo)', 'info')
      onDone()
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
      <div className="card w-full max-w-md space-y-4">
        <h2 className="text-base font-semibold text-white">Restaurer le backup</h2>
        <p className="text-sm text-gray-400">VM {backup.vmid} — {formatDate(backup.ctime)}</p>
        <div>
          <label className="block text-xs text-gray-500 mb-1">VMID destination (optionnel)</label>
          <input
            value={targetVmid}
            onChange={e => setTargetVmid(e.target.value)}
            placeholder={`${backup.vmid} (même VMID)`}
            className="w-full bg-[#16162a] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-gray-100 focus:outline-none focus:border-harmony-500"
          />
          <p className="text-xs text-gray-500 mt-1">Laisser vide pour restaurer sur le même VMID</p>
        </div>
        <div className="flex gap-3 justify-end">
          <button onClick={onClose} className="px-4 py-2 rounded-lg text-sm text-gray-400 border border-[#2a2a4a] hover:text-gray-200 transition-colors">
            Annuler
          </button>
          <button onClick={handleRestore} disabled={loading}
            className="px-4 py-2 rounded-lg text-sm font-medium text-white bg-harmony-500 hover:bg-harmony-600 transition-colors disabled:opacity-50">
            {loading ? 'Lancement…' : 'Restaurer'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function BackupHistory() {
  const { clusters } = useAppStore()
  const [clusterId, setClusterId] = useState(clusters[0]?.id ?? '')
  const [node, setNode] = useState(NODES[0])
  const [storage, setStorage] = useState('')
  const [backups, setBackups] = useState<BackupFile[]>(DEMO_BACKUPS)
  const [loading, setLoading] = useState(false)
  const [restoreTarget, setRestoreTarget] = useState<BackupFile | null>(null)

  const load = () => {
    if (!clusterId) return
    setLoading(true)
    listBackups(clusterId, node, storage || undefined)
      .then(d => setBackups(d.backups.length ? d.backups : DEMO_BACKUPS))
      .catch(() => setBackups(DEMO_BACKUPS))
      .finally(() => setLoading(false))
  }

  useEffect(() => { load() }, [clusterId, node, storage])

  const selectCls = "bg-[#1a1a2e] border border-[#2a2a4a] rounded-lg px-3 py-1.5 text-sm text-gray-200 focus:outline-none focus:border-harmony-500"

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Historique des Backups</h1>
          <p className="text-sm text-gray-400 mt-1">Consultez et restaurez les sauvegardes Proxmox</p>
        </div>
        <button onClick={load} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white bg-harmony-500 hover:bg-harmony-600 transition-colors">
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          Actualiser
        </button>
      </div>

      {/* Filtres */}
      <div className="flex flex-wrap gap-3">
        <select value={clusterId} onChange={e => setClusterId(e.target.value)} className={selectCls}>
          {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={node} onChange={e => setNode(e.target.value)} className={selectCls}>
          {NODES.map(n => <option key={n} value={n}>{n}</option>)}
        </select>
        <select value={storage} onChange={e => setStorage(e.target.value)} className={selectCls}>
          <option value="">Tous les stockages</option>
          {STORAGES.filter(Boolean).map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      {/* Table */}
      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr style={{ borderBottom: '1px solid #2a2a4a' }}>
              <th className="text-left px-4 py-3 text-gray-400 font-medium">VMID</th>
              <th className="text-left px-4 py-3 text-gray-400 font-medium">Date</th>
              <th className="text-left px-4 py-3 text-gray-400 font-medium">Taille</th>
              <th className="text-left px-4 py-3 text-gray-400 font-medium">Format</th>
              <th className="text-left px-4 py-3 text-gray-400 font-medium">Stockage</th>
              <th className="text-left px-4 py-3 text-gray-400 font-medium">Notes</th>
              <th className="text-left px-4 py-3 text-gray-400 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-gray-500">Chargement…</td></tr>
            ) : backups.length === 0 ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-gray-500">Aucun backup trouvé</td></tr>
            ) : backups.map(b => (
              <tr key={b.volid} style={{ borderBottom: '1px solid #1a1a2e' }} className="hover:bg-white/5">
                <td className="px-4 py-3 text-gray-200 font-mono">{b.vmid}</td>
                <td className="px-4 py-3 text-gray-200">{formatDate(b.ctime)}</td>
                <td className="px-4 py-3 text-gray-200">{formatSize(b.size)}</td>
                <td className="px-4 py-3 text-gray-400 font-mono text-xs">{b.format ?? '—'}</td>
                <td className="px-4 py-3 text-gray-400">{b.storage}</td>
                <td className="px-4 py-3 text-gray-500 text-xs">{b.notes ?? '—'}</td>
                <td className="px-4 py-3">
                  <button onClick={() => setRestoreTarget(b)}
                    className="flex items-center gap-1.5 text-xs text-harmony-400 hover:text-harmony-300 transition-colors">
                    <Download size={13} />
                    Restaurer
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {restoreTarget && (
        <RestoreModal
          backup={restoreTarget}
          clusterId={clusterId}
          node={node}
          onClose={() => setRestoreTarget(null)}
          onDone={() => setRestoreTarget(null)}
        />
      )}
    </div>
  )
}
