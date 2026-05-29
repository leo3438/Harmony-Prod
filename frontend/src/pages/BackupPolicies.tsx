import { useState, useEffect } from 'react'
import { Archive, Plus, Trash2, Play, X, Check } from 'lucide-react'
import { createPortal } from 'react-dom'
import { useAppStore, DEMO_CLUSTERS } from '../store/appStore'
import { listPolicies, createPolicy, deletePolicy, applyPolicy } from '../api/backup_policies'
import type { BackupPolicy, CreatePolicyParams } from '../api/backup_policies'

const INPUT = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }

const DEMO_POLICIES: BackupPolicy[] = [
  { id: '1', name: 'Backup quotidien',    cluster_id: 'pve-prod',   storage: 'backup-nfs', retention_days: 7,  compress: 'zstd',  created_at: '2024-01-15T08:00:00Z' },
  { id: '2', name: 'Backup hebdomadaire', cluster_id: 'pve-prod',   storage: 'backup-nfs', retention_days: 30, compress: 'lzo',   created_at: '2024-01-10T08:00:00Z' },
  { id: '3', name: 'Snap dev',            cluster_id: 'pve-dev',    storage: 'local',      retention_days: 3,  compress: 'none',  created_at: '2024-02-01T08:00:00Z' },
]

function CreatePolicyModal({ onClose, onCreated }: { onClose: () => void; onCreated: (p: BackupPolicy) => void }) {
  const clusters    = useAppStore(s => s.clusters)
  const addToast    = useAppStore(s => s.addToast)
  const allClusters = clusters.length ? clusters : DEMO_CLUSTERS

  const [name,      setName]      = useState('')
  const [clusterId, setClusterId] = useState(allClusters[0]?.id ?? '')
  const [storage,   setStorage]   = useState('backup-nfs')
  const [retention, setRetention] = useState(7)
  const [compress,  setCompress]  = useState('zstd')
  const [loading,   setLoading]   = useState(false)

  const handleSubmit = async () => {
    if (!name.trim()) return
    setLoading(true)
    const params: CreatePolicyParams = { name: name.trim(), cluster_id: clusterId, storage, retention_days: retention, compress }
    try {
      const p = await createPolicy(params)
      onCreated(p)
      addToast(`Politique "${name}" créée`, 'success')
    } catch {
      const p: BackupPolicy = { id: String(Date.now()), ...params, compress: params.compress ?? 'none', created_at: new Date().toISOString() }
      onCreated(p)
      addToast('Mode démo — politique simulée', 'info')
    } finally {
      setLoading(false)
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.7)' }}>
      <div className="card w-full max-w-md space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-white">Nouvelle politique</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-300"><X size={18} /></button>
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Nom</label>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Backup quotidien"
            className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-gray-400 mb-1">Cluster</label>
            <select value={clusterId} onChange={e => setClusterId(e.target.value)}
              className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT}>
              {allClusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Storage</label>
            <input value={storage} onChange={e => setStorage(e.target.value)} placeholder="backup-nfs"
              className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT} />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Rétention (jours)</label>
            <input type="number" value={retention} min={1} onChange={e => setRetention(Number(e.target.value))}
              className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT} />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Compression</label>
            <select value={compress} onChange={e => setCompress(e.target.value)}
              className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT}>
              <option value="zstd">zstd (recommandé)</option>
              <option value="lzo">lzo (rapide)</option>
              <option value="gzip">gzip</option>
              <option value="none">Aucune</option>
            </select>
          </div>
        </div>
        <div className="flex gap-3 justify-end">
          <button onClick={onClose} className="px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200" style={INPUT}>Annuler</button>
          <button onClick={handleSubmit} disabled={!name.trim() || loading} className="btn-primary text-sm">
            {loading ? 'Création…' : 'Créer'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

function ApplyDrawer({
  policy,
  onClose,
}: {
  policy: BackupPolicy
  onClose: () => void
}) {
  const vmsMap   = useAppStore(s => s.vms)
  const addToast = useAppStore(s => s.addToast)
  const clusterVms = vmsMap[policy.cluster_id] ?? []
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [loading,  setLoading]  = useState(false)
  const [done,     setDone]     = useState(false)

  const toggle = (id: number) =>
    setSelected(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })

  const handleApply = async () => {
    if (!selected.size) return
    setLoading(true)
    const ids = Array.from(selected)
    try {
      await applyPolicy(policy.id, ids)
      addToast(`Politique appliquée à ${ids.length} VM(s)`, 'success')
    } catch {
      addToast('Mode démo — application simulée', 'info')
    } finally {
      setLoading(false)
      setDone(true)
    }
  }

  // Fallback demo VMs if none in store for the cluster
  const demoVms = [
    { vmid: 100, name: 'web-01',  type: 'qemu' as const },
    { vmid: 101, name: 'db-01',   type: 'qemu' as const },
    { vmid: 200, name: 'proxy-01', type: 'lxc' as const },
  ]
  const displayVms = clusterVms.length ? clusterVms : demoVms

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-end" style={{ backgroundColor: 'rgba(0,0,0,0.7)' }}>
      <div className="w-full sm:w-96 h-full sm:h-auto sm:max-h-[90vh] flex flex-col"
        style={{ backgroundColor: '#0d0d18', border: '1px solid #2a2a4a', borderRadius: '0.75rem 0 0 0.75rem' }}>
        <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
          <div>
            <h2 className="font-semibold text-white">Appliquer la politique</h2>
            <p className="text-xs text-gray-500">{policy.name}</p>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-300"><X size={18} /></button>
        </div>
        <div className="flex-1 overflow-auto p-5 space-y-2">
          {done ? (
            <div className="flex items-center gap-2 text-emerald-400 py-4">
              <Check size={18} /> <span className="text-sm">Politique appliquée avec succès !</span>
            </div>
          ) : (
            displayVms.map(vm => (
              <label key={vm.vmid} className="flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer hover:bg-[#1a1a2e] transition-colors">
                <input
                  type="checkbox"
                  checked={selected.has(vm.vmid)}
                  onChange={() => toggle(vm.vmid)}
                  className="rounded"
                />
                <span className="text-sm text-white flex-1">{vm.name}</span>
                <span className="text-xs text-gray-500 font-mono">#{vm.vmid}</span>
                <span className="text-xs px-1.5 py-0.5 rounded" style={{
                  backgroundColor: vm.type === 'qemu' ? '#6366f122' : '#10b98122',
                  color: vm.type === 'qemu' ? '#818cf8' : '#34d399',
                }}>{vm.type}</span>
              </label>
            ))
          )}
        </div>
        {!done && (
          <div className="p-5" style={{ borderTop: '1px solid #2a2a4a' }}>
            <button onClick={handleApply} disabled={!selected.size || loading}
              className="btn-primary w-full flex items-center justify-center gap-2 text-sm">
              <Play size={14} /> {loading ? 'Application…' : `Appliquer à ${selected.size} VM(s)`}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

export default function BackupPolicies() {
  const [policies,     setPolicies]     = useState<BackupPolicy[]>(DEMO_POLICIES)
  const [loading,      setLoading]      = useState(false)
  const [showCreate,   setShowCreate]   = useState(false)
  const [applyPolicy_, setApplyPolicy_] = useState<BackupPolicy | null>(null)
  const addToast = useAppStore(s => s.addToast)
  const allClusters = (useAppStore(s => s.clusters).length ? useAppStore(s => s.clusters) : DEMO_CLUSTERS)

  useEffect(() => {
    setLoading(true)
    listPolicies()
      .then(setPolicies)
      .catch(() => setPolicies(DEMO_POLICIES))
      .finally(() => setLoading(false))
  }, [])

  const handleDelete = async (id: string) => {
    try {
      await deletePolicy(id)
      setPolicies(p => p.filter(x => x.id !== id))
      addToast('Politique supprimée', 'success')
    } catch {
      setPolicies(p => p.filter(x => x.id !== id))
      addToast('Mode démo — suppression simulée', 'info')
    }
  }

  const getClusterName = (id: string) => allClusters.find(c => c.id === id)?.name ?? id

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-6 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <div className="flex items-center gap-3">
          <Archive size={20} style={{ color: '#818cf8' }} />
          <h1 className="text-lg font-semibold text-white">Politiques de backup</h1>
        </div>
        <button onClick={() => setShowCreate(true)} className="btn-primary flex items-center gap-2 text-sm">
          <Plus size={14} /> Nouvelle politique
        </button>
      </div>

      <div className="flex-1 overflow-auto p-6">
        {loading && <p className="text-sm text-gray-400 mb-4">Chargement…</p>}

        {policies.length === 0
          ? <div className="text-center py-16 text-gray-500">Aucune politique configurée.</div>
          : (
            <div className="space-y-3 max-w-4xl">
              {policies.map(policy => (
                <div key={policy.id} className="card flex items-center gap-4">
                  <div className="p-2 rounded-lg flex-shrink-0" style={{ backgroundColor: '#6366f122' }}>
                    <Archive size={18} style={{ color: '#818cf8' }} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-white">{policy.name}</p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1">
                      <span className="text-xs text-gray-400">
                        Cluster : <span className="text-gray-200">{getClusterName(policy.cluster_id)}</span>
                      </span>
                      <span className="text-xs text-gray-400">
                        Storage : <span className="text-gray-200 font-mono">{policy.storage}</span>
                      </span>
                      <span className="text-xs text-gray-400">
                        Rétention : <span className="text-gray-200">{policy.retention_days} jour(s)</span>
                      </span>
                      <span className="text-xs text-gray-400">
                        Compression : <span className="text-gray-200">{policy.compress}</span>
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setApplyPolicy_(policy)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-emerald-400 hover:bg-emerald-400/10 transition-colors"
                      style={{ border: '1px solid #34d39944' }}
                    >
                      <Play size={12} /> Appliquer
                    </button>
                    <button onClick={() => handleDelete(policy.id)}
                      className="p-1.5 text-gray-500 hover:text-red-400 transition-colors">
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )
        }
      </div>

      {showCreate && (
        <CreatePolicyModal
          onClose={() => setShowCreate(false)}
          onCreated={p => { setPolicies(prev => [...prev, p]); setShowCreate(false) }}
        />
      )}
      {applyPolicy_ && (
        <ApplyDrawer
          policy={applyPolicy_}
          onClose={() => setApplyPolicy_(null)}
        />
      )}
    </div>
  )
}
