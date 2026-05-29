import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, Network, Server, ArrowRightLeft, Settings,
  Search, Box, Loader2, Hash
} from 'lucide-react'
import { useAppStore } from '../../store/appStore'
import { getClusterVms } from '../../api/clusters'
import type { Vm } from '../../api/types'
import clsx from 'clsx'

// ── Pages statiques ────────────────────────────────────────────────────────────

interface PageEntry {
  kind: 'page'
  id: string
  label: string
  sub: string
  icon: React.ReactNode
  path: string
}

const PAGES: PageEntry[] = [
  { kind: 'page', id: 'dashboard', label: 'Dashboard',              sub: "Vue d'ensemble des clusters",    icon: <LayoutDashboard size={15} />, path: '/' },
  { kind: 'page', id: 'topology',  label: 'Topologie réseau',       sub: 'Graphe interactif React Flow',   icon: <Network size={15} />,         path: '/topology' },
  { kind: 'page', id: 'vms',       label: 'VMs & LXC',              sub: 'Liste et actions sur les VMs',   icon: <Server size={15} />,          path: '/vms' },
  { kind: 'page', id: 'migration', label: 'Migration inter-serveur', sub: 'Wizard 5 étapes cross-cluster', icon: <ArrowRightLeft size={15} />,  path: '/migration' },
  { kind: 'page', id: 'settings',  label: 'Paramètres',             sub: "Clusters, métriques, à propos",  icon: <Settings size={15} />,        path: '/settings' },
]

// ── Types résultat ─────────────────────────────────────────────────────────────

interface PageResult  { kind: 'page';  entry: PageEntry }
interface VmResult    { kind: 'vm';    vm: Vm; clusterName: string }
type SearchResult = PageResult | VmResult

// ── Badge statut ───────────────────────────────────────────────────────────────

function StatusDot({ status }: { status: string }) {
  const color =
    status === 'running'   ? '#34d399' :
    status === 'stopped'   ? '#6b7280' :
    status === 'paused'    ? '#fbbf24' :
    status === 'suspended' ? '#60a5fa' : '#6b7280'
  return (
    <span className="flex items-center gap-1 text-xs" style={{ color }}>
      <span className="w-1.5 h-1.5 rounded-full bg-current inline-block" />
      {status}
    </span>
  )
}

// ── Composant principal ────────────────────────────────────────────────────────

export function CommandPalette() {
  const navigate = useNavigate()
  const { clusters, commandPaletteOpen, setCommandPaletteOpen, vms: storeVms } = useAppStore()

  const [query, setQuery]         = useState('')
  const [extraVms, setExtraVms]   = useState<Vm[]>([])
  const [loadingVms, setLoading]  = useState(false)
  const [activeIdx, setActiveIdx] = useState(0)
  const inputRef   = useRef<HTMLInputElement>(null)
  const listRef    = useRef<HTMLDivElement>(null)

  // VMs depuis le store (toujours dispo, contient les démos + vraies données)
  const storeVmList = useMemo(() => Object.values(storeVms).flat(), [storeVms])

  // Tenter de charger des VMs fraîches depuis l'API quand la palette s'ouvre
  useEffect(() => {
    if (!commandPaletteOpen) return
    setQuery('')
    setActiveIdx(0)
    setLoading(true)
    Promise.all(
      clusters.map(c =>
        getClusterVms(c.id)
          .then(list => list.map(v => ({ ...v, cluster_id: c.id })))
          .catch(() => [] as Vm[])
      )
    )
      .then(lists => setExtraVms(lists.flat()))
      .finally(() => setLoading(false))
  }, [commandPaletteOpen, clusters])

  // Fusionner VMs store + API (l'API prime sur le store si disponible)
  const vms = useMemo(() => {
    if (extraVms.length > 0) return extraVms
    return storeVmList
  }, [extraVms, storeVmList])

  // Focus input à l'ouverture
  useEffect(() => {
    if (commandPaletteOpen) {
      setTimeout(() => inputRef.current?.focus(), 30)
    }
  }, [commandPaletteOpen])

  const close = useCallback(() => setCommandPaletteOpen(false), [setCommandPaletteOpen])

  // Résultats filtrés
  const results: SearchResult[] = useMemo(() => {
    const q = query.trim().toLowerCase()

    const pageResults: PageResult[] = PAGES
      .filter(p =>
        !q ||
        p.label.toLowerCase().includes(q) ||
        p.sub.toLowerCase().includes(q)
      )
      .map(p => ({ kind: 'page', entry: p }))

    const clusterName = (id: string) =>
      clusters.find(c => c.id === id)?.name ?? id

    const vmResults: VmResult[] = vms
      .filter(v =>
        !q ||
        v.name.toLowerCase().includes(q) ||
        String(v.vmid).includes(q) ||
        v.node.toLowerCase().includes(q) ||
        v.cluster_id.toLowerCase().includes(q) ||
        clusterName(v.cluster_id).toLowerCase().includes(q)
      )
      .slice(0, 8)
      .map(v => ({ kind: 'vm', vm: v, clusterName: clusterName(v.cluster_id) }))

    return [...pageResults, ...vmResults]
  }, [query, vms, clusters])

  // Clamp activeIdx quand les résultats changent
  useEffect(() => {
    setActiveIdx(i => Math.min(i, Math.max(0, results.length - 1)))
  }, [results.length])

  // Navigation clavier
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { close(); return }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIdx(i => (i + 1) % results.length)
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIdx(i => (i - 1 + results.length) % results.length)
    }
    if (e.key === 'Enter' && results[activeIdx]) {
      executeResult(results[activeIdx])
    }
  }

  const executeResult = (result: SearchResult) => {
    if (result.kind === 'page') {
      navigate(result.entry.path)
    } else {
      navigate('/vms')
    }
    close()
  }

  // Scroll l'élément actif dans la vue
  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-idx="${activeIdx}"]`) as HTMLElement
    el?.scrollIntoView({ block: 'nearest' })
  }, [activeIdx])

  if (!commandPaletteOpen) return null

  // Séparateur pages / VMs dans les résultats
  const firstVmIdx = results.findIndex(r => r.kind === 'vm')

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[15vh]"
      style={{ backgroundColor: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }}
      onMouseDown={e => { if (e.target === e.currentTarget) close() }}
    >
      <div
        className="w-full max-w-xl rounded-2xl overflow-hidden shadow-2xl"
        style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}
      >
        {/* Input */}
        <div className="flex items-center gap-3 px-4 py-3" style={{ borderBottom: '1px solid #2a2a4a' }}>
          <Search size={16} className="text-gray-500 flex-shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={e => { setQuery(e.target.value); setActiveIdx(0) }}
            onKeyDown={handleKeyDown}
            placeholder="Rechercher une page, une VM, un VMID…"
            className="flex-1 bg-transparent text-gray-100 text-sm placeholder:text-gray-600 outline-none"
          />
          {loadingVms && <Loader2 size={14} className="text-gray-500 animate-spin flex-shrink-0" />}
          <kbd
            className="text-[10px] text-gray-600 px-1.5 py-0.5 rounded flex-shrink-0"
            style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
          >
            ESC
          </kbd>
        </div>

        {/* Résultats */}
        <div ref={listRef} className="overflow-y-auto" style={{ maxHeight: '380px' }}>
          {results.length === 0 && (
            <p className="text-center text-gray-500 text-sm py-10">
              Aucun résultat pour « {query} »
            </p>
          )}

          {results.map((result, idx) => {
            const isActive = idx === activeIdx
            const showPageHeader = idx === 0
            const showVmHeader   = idx === firstVmIdx && firstVmIdx !== -1

            return (
              <div key={result.kind === 'page' ? result.entry.id : `${result.vm.cluster_id}-${result.vm.vmid}`}>
                {/* Entêtes de section */}
                {showPageHeader && (
                  <p className="px-4 pt-3 pb-1 text-[11px] font-semibold text-gray-600 uppercase tracking-wider">
                    Pages
                  </p>
                )}
                {showVmHeader && (
                  <p className="px-4 pt-3 pb-1 text-[11px] font-semibold text-gray-600 uppercase tracking-wider"
                     style={{ borderTop: idx > 0 ? '1px solid #2a2a4a' : undefined }}>
                    VMs &amp; LXC
                  </p>
                )}

                {/* Ligne résultat */}
                <button
                  data-idx={idx}
                  onClick={() => executeResult(result)}
                  onMouseEnter={() => setActiveIdx(idx)}
                  className={clsx(
                    'w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors text-sm',
                    isActive ? 'bg-armony-500/15' : 'hover:bg-[#1a1a2e]'
                  )}
                >
                  {result.kind === 'page' ? (
                    <>
                      <span className={clsx('flex-shrink-0', isActive ? 'text-armony-400' : 'text-gray-500')}>
                        {result.entry.icon}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className={clsx('block font-medium', isActive ? 'text-white' : 'text-gray-200')}>
                          {result.entry.label}
                        </span>
                        <span className="block text-xs text-gray-500 truncate">{result.entry.sub}</span>
                      </span>
                      {isActive && (
                        <kbd className="text-[10px] text-gray-600 px-1.5 py-0.5 rounded flex-shrink-0"
                             style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}>↵</kbd>
                      )}
                    </>
                  ) : (
                    <>
                      <span className={clsx(
                        'flex-shrink-0',
                        result.vm.type === 'qemu' ? 'text-blue-400' : 'text-armony-400'
                      )}>
                        <Box size={15} />
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className={clsx('block font-medium', isActive ? 'text-white' : 'text-gray-200')}>
                          {result.vm.name}
                        </span>
                        <span className="flex items-center gap-2 text-xs text-gray-500 mt-0.5">
                          <span className="flex items-center gap-1">
                            <Hash size={10} />{result.vm.vmid}
                          </span>
                          <span>{result.vm.node}</span>
                          <span>{result.clusterName}</span>
                        </span>
                      </span>
                      <span className="flex items-center gap-2 flex-shrink-0">
                        <span className={clsx(
                          'text-[10px] font-mono px-1.5 py-0.5 rounded',
                          result.vm.type === 'qemu'
                            ? 'bg-blue-900/50 text-blue-300'
                            : 'bg-armony-900/50 text-armony-300'
                        )}>
                          {result.vm.type === 'qemu' ? 'VM' : 'LXC'}
                        </span>
                        <StatusDot status={result.vm.status} />
                      </span>
                    </>
                  )}
                </button>
              </div>
            )
          })}
        </div>

        {/* Footer */}
        <div
          className="flex items-center gap-4 px-4 py-2 text-[11px] text-gray-600"
          style={{ borderTop: '1px solid #2a2a4a' }}
        >
          <span><kbd className="font-mono">↑↓</kbd> naviguer</span>
          <span><kbd className="font-mono">↵</kbd> ouvrir</span>
          <span><kbd className="font-mono">esc</kbd> fermer</span>
          <span className="ml-auto">{results.length} résultat{results.length !== 1 ? 's' : ''}</span>
        </div>
      </div>
    </div>,
    document.body
  )
}
