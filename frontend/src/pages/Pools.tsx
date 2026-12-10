import { useState, useEffect } from 'react'
import { Boxes, Plus, Trash2, Users, X, RefreshCw } from 'lucide-react'
import { createPortal } from 'react-dom'
import { useAppStore, DEMO_CLUSTERS } from '../store/appStore'
import { listPools, createPool, deletePool, getPool, addVmsToPool } from '../api/pools'
import type { Pool, PoolDetail } from '../api/pools'

const INPUT = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }

const DEMO_POOLS: Pool[] = [
  { poolid: 'production',    comment: 'VMs de production',      members: 8 },
  { poolid: 'dev-team',      comment: 'Machines de dev',         members: 4 },
  { poolid: 'ci-runners',    comment: 'CI/CD workers',           members: 3 },
  { poolid: 'infrastructure', comment: 'Services infra internes', members: 5 },
]

const DEMO_DETAIL: PoolDetail = {
  poolid: 'production',
  comment: 'VMs de production',
  vms: [
    { vmid: 100, name: 'web-01',  type: 'qemu' },
    { vmid: 101, name: 'web-02',  type: 'qemu' },
    { vmid: 102, name: 'db-01',   type: 'qemu' },
    { vmid: 200, name: 'proxy-01', type: 'lxc' },
  ],
}

function CreatePoolModal({ onClose, onCreated }: { onClose: () => void; onCreated: (p: Pool) => void }) {
  const [name,    setName]    = useState('')
  const [comment, setComment] = useState('')
  const [loading, setLoading] = useState(false)
  const clusters  = useAppStore(s => s.clusters)
  const allClusters = clusters.length ? clusters : DEMO_CLUSTERS
  const [clusterId, setClusterId] = useState(allClusters[0]?.id ?? '')
  const addToast  = useAppStore(s => s.addToast)

  const handleSubmit = async () => {
    if (!name.trim()) return
    setLoading(true)
    try {
      await createPool(clusterId, name.trim(), comment.trim() || undefined)
      const p: Pool = { poolid: name.trim(), comment: comment.trim() || undefined, members: 0 }
      onCreated(p)
      addToast(`Pool "${name}" créé`, 'success')
    } catch {
      const p: Pool = { poolid: name.trim(), comment: comment.trim() || undefined, members: 0 }
      onCreated(p)
      addToast('Mode démo — pool simulé', 'info')
    } finally {
      setLoading(false)
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.7)' }}>
      <div className="card w-full max-w-md space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-white">Créer un pool</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-300"><X size={18} /></button>
        </div>
        <div>
          <label className="block text-sm text-gray-400 mb-1">Cluster</label>
          <select value={clusterId} onChange={e => setClusterId(e.target.value)}
            className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT}>
            {allClusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-sm text-gray-400 mb-1">Nom du pool</label>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="mon-pool"
            className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT} />
        </div>
        <div>
          <label className="block text-sm text-gray-400 mb-1">Commentaire</label>
          <input value={comment} onChange={e => setComment(e.target.value)} placeholder="Description…"
            className="w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT} />
        </div>
        <div className="flex gap-3 justify-end">
          <button onClick={onClose} className="px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200"
            style={INPUT}>Annuler</button>
          <button onClick={handleSubmit} disabled={!name.trim() || loading} className="btn-primary text-sm">
            {loading ? 'Création…' : 'Créer'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

function PoolDetailDrawer({
  pool,
  clusterId,
  onClose,
}: {
  pool: Pool
  clusterId: string
  onClose: () => void
}) {
  const [detail,      setDetail]      = useState<PoolDetail | null>(null)
  const [loading,     setLoading]     = useState(true)
  const [vmidInput,   setVmidInput]   = useState('')
  const [addLoading,  setAddLoading]  = useState(false)
  const addToast = useAppStore(s => s.addToast)

  useEffect(() => {
    setLoading(true)
    getPool(clusterId, pool.poolid)
      .then(setDetail)
      .catch(() => setDetail({ ...DEMO_DETAIL, poolid: pool.poolid, comment: pool.comment }))
      .finally(() => setLoading(false))
  }, [clusterId, pool.poolid, pool.comment])

  const handleAdd = async () => {
    const ids = vmidInput.split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n))
    if (!ids.length) return
    setAddLoading(true)
    try {
      await addVmsToPool(clusterId, pool.poolid, ids)
      addToast(`VMIDs ${ids.join(', ')} ajoutés`, 'success')
      setVmidInput('')
      if (detail) setDetail({ ...detail, vms: [...detail.vms, ...ids.map(id => ({ vmid: id, name: `vm-${id}`, type: 'qemu' }))] })
    } catch {
      addToast('Mode démo — assignation simulée', 'info')
      setVmidInput('')
    } finally {
      setAddLoading(false)
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-end" style={{ backgroundColor: 'rgba(0,0,0,0.7)' }}>
      <div className="w-full sm:w-96 h-full sm:h-auto sm:max-h-[90vh] flex flex-col"
        style={{ backgroundColor: '#0d0d18', border: '1px solid #2a2a4a', borderRadius: '0.75rem 0 0 0.75rem' }}>
        <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
          <div>
            <h2 className="font-semibold text-white">{pool.poolid}</h2>
            {pool.comment && <p className="text-xs text-gray-500">{pool.comment}</p>}
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-300"><X size={18} /></button>
        </div>
        <div className="flex-1 overflow-auto p-5 space-y-4">
          {loading
            ? <p className="text-sm text-gray-400">Chargement…</p>
            : detail?.vms.length
              ? detail.vms.map(vm => (
                  <div key={vm.vmid} className="flex items-center justify-between px-3 py-2 rounded-lg" style={INPUT}>
                    <div>
                      <span className="text-sm font-medium text-white">{vm.name}</span>
                      <span className="ml-2 text-xs text-gray-500 font-mono">#{vm.vmid}</span>
                    </div>
                    <span className="text-xs px-2 py-0.5 rounded-full" style={{
                      backgroundColor: vm.type === 'qemu' ? '#6366f122' : '#10b98122',
                      color: vm.type === 'qemu' ? '#818cf8' : '#34d399',
                    }}>{vm.type}</span>
                  </div>
                ))
              : <p className="text-sm text-gray-500">Aucune VM dans ce pool.</p>
          }
        </div>
        <div className="p-5 space-y-2" style={{ borderTop: '1px solid #2a2a4a' }}>
          <label className="block text-xs text-gray-400">Assigner VMIDs (séparés par virgule)</label>
          <div className="flex gap-2">
            <input value={vmidInput} onChange={e => setVmidInput(e.target.value)} placeholder="100, 101, 102"
              className="flex-1 text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT} />
            <button onClick={handleAdd} disabled={!vmidInput || addLoading} className="btn-primary text-sm py-2">
              {addLoading ? <RefreshCw size={14} className="animate-spin" /> : 'Ajouter'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export default function Pools() {
  const clusters = useAppStore(s => s.clusters)
  const addToast = useAppStore(s => s.addToast)
  const allClusters = clusters.length ? clusters : DEMO_CLUSTERS

  const [clusterId,    setClusterId]    = useState(allClusters[0]?.id ?? '')
  const [pools,        setPools]        = useState<Pool[]>(DEMO_POOLS)
  const [loading,      setLoading]      = useState(false)
  const [showCreate,   setShowCreate]   = useState(false)
  const [detailPool,   setDetailPool]   = useState<Pool | null>(null)

  const loadPools = () => {
    setLoading(true)
    listPools(clusterId)
      .then(setPools)
      .catch(() => setPools(DEMO_POOLS))
      .finally(() => setLoading(false))
  }

  useEffect(() => { loadPools() }, [clusterId]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleDelete = async (poolid: string) => {
    try {
      await deletePool(clusterId, poolid)
      setPools(p => p.filter(x => x.poolid !== poolid))
      addToast(`Pool "${poolid}" supprimé`, 'success')
    } catch {
      setPools(p => p.filter(x => x.poolid !== poolid))
      addToast('Mode démo — suppression simulée', 'info')
    }
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-6 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <div className="flex items-center gap-3">
          <Boxes size={20} style={{ color: '#818cf8' }} />
          <h1 className="text-lg font-semibold text-white">Pools de ressources</h1>
        </div>
        <div className="flex items-center gap-3">
          <select value={clusterId} onChange={e => setClusterId(e.target.value)}
            className="text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none" style={INPUT}>
            {allClusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button onClick={() => setShowCreate(true)} className="btn-primary flex items-center gap-2 text-sm">
            <Plus size={14} /> Créer pool
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-6">
        {loading && <p className="text-sm text-gray-400 mb-4">Chargement…</p>}

        {pools.length === 0
          ? <div className="text-center py-16 text-gray-500">Aucun pool configuré.</div>
          : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {pools.map(pool => (
                <div key={pool.poolid} className="card hover:border-harmony-400/40 transition-colors cursor-default space-y-3">
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="font-semibold text-white">{pool.poolid}</h3>
                      {pool.comment && <p className="text-xs text-gray-500 mt-0.5">{pool.comment}</p>}
                    </div>
                    <button onClick={() => handleDelete(pool.poolid)}
                      className="text-gray-600 hover:text-red-400 transition-colors p-1">
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <div className="flex items-center gap-2 text-sm text-gray-400">
                    <Users size={14} />
                    <span>{pool.members ?? 0} membres</span>
                  </div>
                  <button
                    onClick={() => setDetailPool(pool)}
                    className="w-full text-sm py-1.5 rounded-lg text-harmony-400 hover:bg-harmony-500/10 transition-colors"
                    style={{ border: '1px solid #3a3a6a' }}
                  >
                    Voir les membres
                  </button>
                </div>
              ))}
            </div>
          )
        }
      </div>

      {showCreate && (
        <CreatePoolModal
          onClose={() => setShowCreate(false)}
          onCreated={p => { setPools(prev => [...prev, p]); setShowCreate(false) }}
        />
      )}
      {detailPool && (
        <PoolDetailDrawer
          pool={detailPool}
          clusterId={clusterId}
          onClose={() => setDetailPool(null)}
        />
      )}
    </div>
  )
}
