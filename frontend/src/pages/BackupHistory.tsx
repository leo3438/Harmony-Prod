import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { BookOpen, RefreshCw, Download } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { listBackups } from '../api/backupHistory'
import { getClusterNodes } from '../api/clusters'
import { errorMessage } from '../api/errors'
import { LoadError } from '../components/ui/LoadError'
import { UnreadableStorages } from '../components/backups/UnreadableStorages'
import type { BackupFile } from '../api/backupHistory'

function formatSize(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(0)} MB`
  return `${(bytes / 1e3).toFixed(0)} KB`
}

function formatDate(ctime: number): string {
  return new Date(ctime * 1000).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
}

export default function BackupHistory() {
  const { clusters, addToast } = useAppStore()
  const navigate = useNavigate()
  const [clusterId, setClusterId] = useState(clusters[0]?.id ?? '')
  const [node, setNode] = useState('')
  const [nodes, setNodes] = useState<string[]>([])
  const [storage, setStorage] = useState('')
  const [backups, setBackups] = useState<BackupFile[]>([])
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [unreadable, setUnreadable] = useState<string[]>([])

  const load = () => {
    setBackups([])
    setUnreadable([])
    setLoadError(null)
    if (!clusterId || !node) return
    setLoading(true)
    listBackups(clusterId, node)
      .then(d => { setBackups(d.backups); setUnreadable(d.errors) })
      .catch(e => setLoadError(errorMessage(e)))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    setNode('')
    setNodes([])
    if (!clusterId) return
    getClusterNodes(clusterId)
      .then(list => {
        const online = list.filter(n => n.status === 'online').map(n => n.node)
        setNodes(online)
        setNode(online[0] ?? '')
      })
      .catch(e => addToast(`Impossible de lire les nœuds : ${errorMessage(e)}`, 'error'))
  }, [clusterId, addToast])

  useEffect(() => { setStorage(''); load() }, [node])

  const storages = [...new Set(backups.map(b => b.storage))]
  const shown = backups.filter(b => !storage || b.storage === storage)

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
          {nodes.map(n => <option key={n} value={n}>{n}</option>)}
        </select>
        <select value={storage} onChange={e => setStorage(e.target.value)} className={selectCls}>
          <option value="">Tous les stockages</option>
          {storages.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      <LoadError message={loadError} />
      <UnreadableStorages errors={unreadable} />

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
            ) : loadError ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-gray-500">Liste non lue</td></tr>
            ) : shown.length === 0 ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-gray-500">Aucun backup trouvé</td></tr>
            ) : shown.map(b => (
              <tr key={b.volid} style={{ borderBottom: '1px solid #1a1a2e' }} className="hover:bg-white/5">
                <td className="px-4 py-3 text-gray-200 font-mono">{b.vmid}</td>
                <td className="px-4 py-3 text-gray-200">{formatDate(b.ctime)}</td>
                <td className="px-4 py-3 text-gray-200">{formatSize(b.size)}</td>
                <td className="px-4 py-3 text-gray-400 font-mono text-xs">{b.format ?? '—'}</td>
                <td className="px-4 py-3 text-gray-400">{b.storage}</td>
                <td className="px-4 py-3 text-gray-500 text-xs">{b.notes ?? '—'}</td>
                <td className="px-4 py-3">
                  <button onClick={() => navigate('/restore-wizard', { state: { clusterId, volid: b.volid } })}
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

    </div>
  )
}
