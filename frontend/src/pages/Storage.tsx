import { useState, useEffect, useCallback } from 'react'
import {
  Database, RefreshCw, ChevronDown, ChevronUp,
  HardDrive, Server, Share2, AlertCircle, FileArchive, Disc
} from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { listStorages, listStorageContent } from '../api/storage'
import type { StoragePool, StorageItem } from '../api/storage'
import clsx from 'clsx'
import { format, fromUnixTime } from 'date-fns'
import { fr } from 'date-fns/locale'

// ── Demo data ──────────────────────────────────────────────────────────────────

const DEMO_STORAGES: StoragePool[] = [
  { storage: 'local',       type: 'dir',     content: 'iso,backup,vztmpl', active: 1, enabled: 1, used: 48  * 1024**3, total: 120  * 1024**3, avail: 72  * 1024**3, shared: 0, _node: 'pve-01', _shared: false },
  { storage: 'local-lvm',   type: 'lvmthin', content: 'rootdir,images',    active: 1, enabled: 1, used: 180 * 1024**3, total: 500  * 1024**3, avail: 320 * 1024**3, shared: 0, _node: 'pve-01', _shared: false },
  { storage: 'backup-nfs',  type: 'nfs',     content: 'backup',            active: 1, enabled: 1, used: 300 * 1024**3, total: 1024 ** 4,      avail: 724 * 1024**3, shared: 1, _node: 'pve-01', _shared: true  },
  { storage: 'ceph-pool',   type: 'rbd',     content: 'images,rootdir',    active: 1, enabled: 1, used: 2   * 1024**4, total: 8    * 1024**4, avail: 6   * 1024**4, shared: 1, _node: 'pve-02', _shared: true  },
  { storage: 'iso-store',   type: 'dir',     content: 'iso',               active: 1, enabled: 1, used: 12  * 1024**3, total: 50   * 1024**3, avail: 38  * 1024**3, shared: 0, _node: 'pve-02', _shared: false },
  { storage: 'old-storage', type: 'nfs',     content: 'backup',            active: 0, enabled: 0, used: 0,             total: 200  * 1024**3, avail: 200 * 1024**3, shared: 0, _node: 'pve-03', _shared: false },
]

const DEMO_CONTENT: StorageItem[] = [
  { volid: 'local:iso/debian-12.iso',   content: 'iso',    format: 'iso',     size: 600 * 1024**2, ctime: Date.now() / 1000 - 86400 * 30 },
  { volid: 'local:iso/ubuntu-24.iso',   content: 'iso',    format: 'iso',     size: 1.2 * 1024**3, ctime: Date.now() / 1000 - 86400 * 10 },
  { volid: 'local:backup/vzdump-qemu-100-2024_01_15.zst', content: 'backup', format: 'vma.zst', size: 2.1 * 1024**3, ctime: Date.now() / 1000 - 86400, vmid: 100 },
]

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtBytes(b: number) {
  if (!b) return '0 o'
  if (b >= 1024**4) return `${(b / 1024**4).toFixed(1)} To`
  if (b >= 1024**3) return `${(b / 1024**3).toFixed(1)} Go`
  if (b >= 1024**2) return `${(b / 1024**2).toFixed(0)} Mo`
  return `${(b / 1024).toFixed(0)} Ko`
}

function fmtDate(ts: number) {
  return format(fromUnixTime(ts), 'dd MMM yyyy', { locale: fr })
}

function usagePct(pool: StoragePool) {
  if (!pool.total || pool.total === 0) return 0
  const used = pool.used ?? (pool.total - (pool.avail ?? 0))
  return Math.min(100, (used / pool.total) * 100)
}

function usedBytes(pool: StoragePool) {
  return pool.used ?? (pool.total && pool.avail ? pool.total - pool.avail : 0)
}

const TYPE_COLOR: Record<string, string> = {
  dir:     'bg-blue-900/50 text-blue-300',
  lvm:     'bg-purple-900/50 text-purple-300',
  lvmthin: 'bg-purple-900/50 text-purple-300',
  nfs:     'bg-yellow-900/50 text-yellow-300',
  cifs:    'bg-yellow-900/50 text-yellow-300',
  rbd:     'bg-orange-900/50 text-orange-300',
  zfspool: 'bg-cyan-900/50 text-cyan-300',
  btrfs:   'bg-cyan-900/50 text-cyan-300',
  pbs:     'bg-red-900/50 text-red-300',
}

const CONTENT_TAGS: Record<string, { label: string; color: string }> = {
  images:   { label: 'images',   color: 'text-blue-400' },
  rootdir:  { label: 'rootdir',  color: 'text-indigo-400' },
  backup:   { label: 'backup',   color: 'text-emerald-400' },
  iso:      { label: 'iso',      color: 'text-yellow-400' },
  vztmpl:   { label: 'template', color: 'text-orange-400' },
  snippets: { label: 'snippets', color: 'text-gray-400' },
}

function Bar({ pct }: { pct: number }) {
  const color = pct >= 90 ? '#ef4444' : pct >= 75 ? '#f59e0b' : '#6366f1'
  return (
    <div className="w-full h-1.5 rounded-full" style={{ backgroundColor: '#2a2a4a' }}>
      <div className="h-1.5 rounded-full transition-all duration-500"
           style={{ width: `${pct}%`, backgroundColor: color }} />
    </div>
  )
}

// ── Card storage ──────────────────────────────────────────────────────────────

function StorageCard({
  pool, clusterId, onBrowse, browsing, content, contentLoading,
}: {
  pool: StoragePool
  clusterId: string
  onBrowse: (pool: StoragePool) => void
  browsing: boolean
  content: StorageItem[]
  contentLoading: boolean
}) {
  const pct    = usagePct(pool)
  const used   = usedBytes(pool)
  const total  = pool.total ?? 0
  const active = pool.active !== 0 && pool.enabled !== 0
  const tags   = (pool.content ?? '').split(',').map(s => s.trim()).filter(Boolean)

  return (
    <div className="card space-y-3" style={{ opacity: active ? 1 : 0.55 }}>
      {/* En-tête */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-semibold text-white text-sm font-mono">{pool.storage}</h3>
            <span className={clsx(
              'text-[11px] font-mono px-1.5 py-0.5 rounded',
              TYPE_COLOR[pool.type] ?? 'bg-gray-800 text-gray-400'
            )}>
              {pool.type}
            </span>
            {pool._shared && (
              <span title="Stockage partagé" className="text-harmony-400">
                <Share2 size={12} />
              </span>
            )}
            {!active && (
              <span className="text-[11px] text-red-400 flex items-center gap-1">
                <AlertCircle size={10} /> inactif
              </span>
            )}
          </div>
          <p className="text-[11px] text-gray-500 mt-0.5 flex items-center gap-1">
            <Server size={10} />
            {pool._node}
          </p>
        </div>
        {/* Usage chiffré */}
        {total > 0 && (
          <div className="text-right flex-shrink-0">
            <p className="text-sm font-mono text-white">{pct.toFixed(0)}%</p>
            <p className="text-[11px] text-gray-500">{fmtBytes(used)} / {fmtBytes(total)}</p>
          </div>
        )}
      </div>

      {/* Barre usage */}
      {total > 0 && <Bar pct={pct} />}

      {/* Tags contenu */}
      {tags.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap">
          {tags.map(t => {
            const meta = CONTENT_TAGS[t]
            return (
              <span key={t} className={clsx(
                'text-[11px] px-1.5 py-0.5 rounded',
                meta ? meta.color : 'text-gray-500',
                'bg-white/5'
              )}>
                {meta?.label ?? t}
              </span>
            )
          })}
        </div>
      )}

      {/* Bouton parcourir */}
      {active && (
        <button
          onClick={() => onBrowse(pool)}
          className="flex items-center justify-between w-full text-xs text-gray-400 hover:text-gray-200 pt-2 transition-colors"
          style={{ borderTop: '1px solid #2a2a4a' }}
        >
          <span>Parcourir le contenu</span>
          {browsing ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
        </button>
      )}

      {/* Contenu déroulé */}
      {browsing && (
        <div className="space-y-1.5 pt-1">
          {contentLoading ? (
            <div className="flex items-center gap-2 text-gray-500 text-xs py-2">
              <RefreshCw size={11} className="animate-spin" />
              Chargement…
            </div>
          ) : content.length === 0 ? (
            <p className="text-xs text-gray-500 py-1">Aucun fichier</p>
          ) : (
            content.slice(0, 10).map(item => {
              const filename = item.volid.split('/').pop() ?? item.volid
              const isBackup = item.content === 'backup'
              const isIso    = item.content === 'iso'
              return (
                <div key={item.volid} className="flex items-center gap-2 py-1"
                     style={{ borderTop: '1px solid rgba(42,42,74,0.4)' }}>
                  <div className="flex-shrink-0 text-gray-600">
                    {isBackup ? <FileArchive size={11} /> : isIso ? <Disc size={11} /> : <HardDrive size={11} />}
                  </div>
                  <span className="text-[11px] text-gray-300 font-mono truncate flex-1" title={filename}>
                    {filename}
                  </span>
                  <span className="text-[11px] text-gray-500 flex-shrink-0">
                    {item.size ? fmtBytes(item.size) : ''}
                  </span>
                  {item.ctime && (
                    <span className="text-[11px] text-gray-600 flex-shrink-0">
                      {fmtDate(item.ctime)}
                    </span>
                  )}
                </div>
              )
            })
          )}
          {content.length > 10 && (
            <p className="text-[11px] text-gray-600 text-center">
              + {content.length - 10} autres fichiers
            </p>
          )}
        </div>
      )}
    </div>
  )
}

// ── Page principale ────────────────────────────────────────────────────────────

export default function Storage() {
  const clusters  = useAppStore(s => s.clusters)
  const [clusterId, setClusterId]   = useState(() => clusters[0]?.id ?? '')
  const [storages,  setStorages]    = useState<StoragePool[]>([])
  const [nodes,     setNodes]       = useState<string[]>([])
  const [loading,   setLoading]     = useState(true)
  const [filterType, setFilterType] = useState('all')

  // Navigation contenu
  const [browsePool,     setBrowsePool]     = useState<string | null>(null)
  const [browseContent,  setBrowseContent]  = useState<StorageItem[]>([])
  const [browseLoading,  setBrowseLoading]  = useState(false)

  useEffect(() => {
    if (!clusterId && clusters.length > 0) setClusterId(clusters[0].id)
  }, [clusters])

  const load = useCallback(async () => {
    if (!clusterId) return
    setLoading(true)
    setBrowsePool(null)
    try {
      const res = await listStorages(clusterId)
      setStorages(res.storages.length > 0 ? res.storages : DEMO_STORAGES)
      setNodes(res.nodes)
    } catch {
      setStorages(DEMO_STORAGES)
      setNodes(['pve-01', 'pve-02', 'pve-03'])
    } finally {
      setLoading(false)
    }
  }, [clusterId])

  useEffect(() => { load() }, [load])

  const handleBrowse = async (pool: StoragePool) => {
    const key = pool.storage
    if (browsePool === key) { setBrowsePool(null); return }
    setBrowsePool(key)
    setBrowseLoading(true)
    setBrowseContent([])
    try {
      const items = await listStorageContent(clusterId, pool.storage, pool._node)
      setBrowseContent(items.length > 0 ? items : DEMO_CONTENT)
    } catch {
      setBrowseContent(DEMO_CONTENT)
    } finally {
      setBrowseLoading(false)
    }
  }

  // ── Métriques globales ────────────────────────────────────────────────────────

  const activeStorages = storages.filter(s => s.active !== 0 && s.enabled !== 0)
  const totalCapacity  = activeStorages.reduce((acc, s) => acc + (s.total ?? 0), 0)
  const totalUsed      = activeStorages.reduce((acc, s) => acc + usedBytes(s), 0)
  const totalAvail     = activeStorages.reduce((acc, s) => acc + (s.avail ?? 0), 0)
  const globalPct      = totalCapacity > 0 ? (totalUsed / totalCapacity) * 100 : 0

  // ── Filtres ───────────────────────────────────────────────────────────────────

  const types = ['all', ...new Set(storages.map(s => s.type))]
  const filtered = storages.filter(s =>
    filterType === 'all' || s.type === filterType
  )

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-white flex items-center gap-2">
            <Database size={20} className="text-harmony-400" />
            Stockage
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {activeStorages.length} pool{activeStorages.length > 1 ? 's' : ''} actif{activeStorages.length > 1 ? 's' : ''}
            {nodes.length > 0 && <span> · {nodes.length} noeud{nodes.length > 1 ? 's' : ''}</span>}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {clusters.length > 1 && (
            <select
              value={clusterId}
              onChange={e => setClusterId(e.target.value)}
              className="text-sm text-gray-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-harmony-500"
              style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
            >
              {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          <button
            onClick={load}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-[#1a1a2e]"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Résumé global */}
      {!loading && totalCapacity > 0 && (
        <div className="grid grid-cols-3 gap-4">
          {[
            { label: 'Capacité totale', value: fmtBytes(totalCapacity), color: 'text-harmony-400' },
            { label: 'Utilisé',         value: fmtBytes(totalUsed),     color: globalPct >= 80 ? 'text-red-400' : 'text-yellow-400' },
            { label: 'Disponible',      value: fmtBytes(totalAvail),    color: 'text-emerald-400' },
          ].map(({ label, value, color }) => (
            <div key={label} className="card text-center py-4">
              <p className={clsx('text-xl font-bold', color)}>{value}</p>
              <p className="text-xs text-gray-500 mt-1">{label}</p>
            </div>
          ))}
        </div>
      )}

      {/* Barre globale */}
      {!loading && totalCapacity > 0 && (
        <div className="card space-y-2">
          <div className="flex justify-between text-xs text-gray-400">
            <span>Utilisation globale</span>
            <span className="font-mono">{globalPct.toFixed(1)}%</span>
          </div>
          <Bar pct={globalPct} />
          <div className="flex gap-4 text-[11px] text-gray-500">
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-harmony-500 inline-block" />
              Utilisé : {fmtBytes(totalUsed)}
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[#2a2a4a] inline-block" />
              Libre : {fmtBytes(totalAvail)}
            </span>
          </div>
        </div>
      )}

      {/* Filtres par type */}
      {!loading && types.length > 2 && (
        <div className="flex gap-1.5 flex-wrap">
          {types.map(t => (
            <button
              key={t}
              onClick={() => setFilterType(t)}
              className={clsx(
                'px-3 py-1 rounded-lg text-xs font-medium transition-colors',
                filterType === t
                  ? 'bg-harmony-600 text-white'
                  : 'text-gray-400 hover:text-gray-200'
              )}
              style={filterType !== t ? { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' } : {}}
            >
              {t === 'all' ? `Tous (${storages.length})` : t}
            </button>
          ))}
        </div>
      )}

      {/* Grille de cards */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="card animate-pulse space-y-3">
              <div className="h-5 rounded w-1/3" style={{ backgroundColor: '#1a1a2e' }} />
              <div className="h-2 rounded" style={{ backgroundColor: '#1a1a2e' }} />
              <div className="h-2 rounded w-2/3" style={{ backgroundColor: '#1a1a2e' }} />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="card text-center py-12">
          <Database size={32} className="mx-auto text-gray-600 mb-3" />
          <p className="text-gray-500">Aucun stockage trouve</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map(pool => (
            <StorageCard
              key={`${pool._node}-${pool.storage}`}
              pool={pool}
              clusterId={clusterId}
              onBrowse={handleBrowse}
              browsing={browsePool === pool.storage}
              content={browsePool === pool.storage ? browseContent : []}
              contentLoading={browsePool === pool.storage && browseLoading}
            />
          ))}
        </div>
      )}
    </div>
  )
}
