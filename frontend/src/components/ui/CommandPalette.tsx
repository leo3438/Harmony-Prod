import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, Network, Server, ArrowRightLeft, Settings,
  Search, Box, Loader2, Hash, Shield, Key, BookOpen, Activity,
  FileText, Cpu, ArchiveRestore, ScrollText
} from 'lucide-react'
import { useAppStore } from '../../store/appStore'
import { errorMessage } from '../../api/errors'
import { getClusterVms } from '../../api/clusters'
import { listSslCerts, listSshKeys, listRunbooks, listDrPlans } from '../../api/sysadmin'
import type { Vm } from '../../api/types'
import type { SslCert, SshKey, Runbook, DrPlan } from '../../api/sysadmin'
import clsx from 'clsx'

// ── Pages statiques ──────────────────────────────────────────────────────────
interface PageEntry { kind: 'page'; id: string; label: string; sub: string; icon: React.ReactNode; path: string }

const PAGES: PageEntry[] = [
  { kind: 'page', id: 'dashboard',     label: 'Dashboard',              sub: "Vue d'ensemble des clusters",    icon: <LayoutDashboard size={15} />, path: '/' },
  { kind: 'page', id: 'topology',      label: 'Topologie réseau',       sub: 'Graphe interactif React Flow',   icon: <Network size={15} />,         path: '/topology' },
  { kind: 'page', id: 'vms',           label: 'VMs & LXC',              sub: 'Liste et actions sur les VMs',   icon: <Server size={15} />,          path: '/vms' },
  { kind: 'page', id: 'migration',     label: 'Migration inter-serveur', sub: 'Wizard 5 étapes cross-cluster', icon: <ArrowRightLeft size={15} />,  path: '/migration' },
  { kind: 'page', id: 'sla',           label: 'SLA & Uptime',           sub: 'Disponibilité par VM',           icon: <Activity size={15} />,        path: '/sla' },
  { kind: 'page', id: 'patch-manager', label: 'Patch Manager',          sub: 'Mises à jour par nœud',          icon: <Cpu size={15} />,             path: '/patch-manager' },
  { kind: 'page', id: 'ssl-certs',     label: 'Certificats SSL',        sub: 'Suivi expiration certs',         icon: <Shield size={15} />,          path: '/ssl-certs' },
  { kind: 'page', id: 'ssh-keys',      label: 'Clés SSH',               sub: 'Inventaire clés SSH',            icon: <Key size={15} />,             path: '/ssh-keys' },
  { kind: 'page', id: 'runbooks',      label: 'Runbooks',               sub: 'Procédures opérationnelles',     icon: <BookOpen size={15} />,        path: '/runbooks' },
  { kind: 'page', id: 'dr-plans',      label: 'Plans DR',               sub: 'Plans de reprise d\'activité',   icon: <Shield size={15} />,          path: '/dr-plans' },
  { kind: 'page', id: 'restore',       label: 'Restore Wizard',         sub: 'Restauration guidée',            icon: <ArchiveRestore size={15} />,  path: '/restore-wizard' },
  { kind: 'page', id: 'logs',          label: 'Logs agrégés',           sub: 'Multi-VM log viewer',            icon: <ScrollText size={15} />,      path: '/log-aggregation' },
  { kind: 'page', id: 'api-docs',      label: 'API Docs',               sub: 'Documentation API REST',         icon: <FileText size={15} />,        path: '/api-docs' },
  { kind: 'page', id: 'accounts',      label: 'Comptes Harmony',        sub: "Accès à l'application",          icon: <Key size={15} />,             path: '/accounts' },
  { kind: 'page', id: 'settings',      label: 'Paramètres',             sub: "Clusters, métriques, SMTP",      icon: <Settings size={15} />,        path: '/settings' },
]

// ── Types résultat ────────────────────────────────────────────────────────────
interface PageResult    { kind: 'page';    entry: PageEntry }
interface VmResult      { kind: 'vm';      vm: Vm; clusterName: string }
interface SslResult     { kind: 'ssl';     cert: SslCert }
interface SshResult     { kind: 'ssh';     key: SshKey }
interface RunbookResult { kind: 'runbook'; rb: Runbook }
interface DrResult      { kind: 'dr';      plan: DrPlan }
type SearchResult = PageResult | VmResult | SslResult | SshResult | RunbookResult | DrResult

function daysUntil(d: string) { return Math.ceil((new Date(d).getTime() - Date.now()) / 86400000) }

function StatusDot({ status }: { status: string }) {
  const color = status === 'running' ? '#34d399' : status === 'stopped' ? '#6b7280' : '#fbbf24'
  return <span className="flex items-center gap-1 text-xs" style={{ color }}><span className="w-1.5 h-1.5 rounded-full bg-current inline-block" />{status}</span>
}

// ── Composant principal ───────────────────────────────────────────────────────
export function CommandPalette() {
  const navigate = useNavigate()
  const { clusters, commandPaletteOpen, setCommandPaletteOpen, vms: storeVms } = useAppStore()

  const [query, setQuery]       = useState('')
  const [extraVms, setExtraVms] = useState<Vm[]>([])
  const [certs, setCerts]       = useState<SslCert[]>([])
  const [sshKeys, setSshKeys]   = useState<SshKey[]>([])
  const [runbooks, setRunbooks] = useState<Runbook[]>([])
  const [drPlans, setDrPlans]   = useState<DrPlan[]>([])
  const [loading, setLoading]   = useState(false)
  // What could not be read: its results are missing
  const [unread, setUnread]     = useState<string[]>([])
  const [activeIdx, setActiveIdx] = useState(0)
  const inputRef  = useRef<HTMLInputElement>(null)
  const listRef   = useRef<HTMLDivElement>(null)

  const storeVmList = useMemo(() => Object.values(storeVms).flat(), [storeVms])

  useEffect(() => {
    if (!commandPaletteOpen) return
    setQuery(''); setActiveIdx(0); setLoading(true); setUnread([])
    const missed: string[] = []
    const miss = (what: string) => (e: unknown) => { missed.push(`${what} : ${errorMessage(e)}`); throw e }
    Promise.allSettled([
      Promise.all(clusters.map(c => getClusterVms(c.id).then(l => l.map(v => ({ ...v, cluster_id: c.id })))
        .catch(e => { missed.push(`${c.name} : ${errorMessage(e)}`); return [] as Vm[] }))).then(l => l.flat()),
      listSslCerts().catch(miss('Certificats SSL')),
      listSshKeys().catch(miss('Clés SSH')),
      listRunbooks().catch(miss('Runbooks')),
      listDrPlans().catch(miss('Plans de reprise')),
    ]).then(([vmRes, sslRes, sshRes, rbRes, drRes]) => {
      if (vmRes.status  === 'fulfilled') setExtraVms(vmRes.value)
      if (sslRes.status === 'fulfilled') setCerts(sslRes.value)
      if (sshRes.status === 'fulfilled') setSshKeys(sshRes.value)
      if (rbRes.status  === 'fulfilled') setRunbooks(rbRes.value)
      if (drRes.status  === 'fulfilled') setDrPlans(drRes.value)
      setUnread(missed)
    }).finally(() => setLoading(false))
  }, [commandPaletteOpen, clusters])

  const vms = useMemo(() => extraVms.length > 0 ? extraVms : storeVmList, [extraVms, storeVmList])

  useEffect(() => {
    if (commandPaletteOpen) setTimeout(() => inputRef.current?.focus(), 30)
  }, [commandPaletteOpen])

  const close = useCallback(() => setCommandPaletteOpen(false), [setCommandPaletteOpen])

  const results: SearchResult[] = useMemo(() => {
    const q = query.trim().toLowerCase()
    const m = (s: string) => !q || s.toLowerCase().includes(q)
    const clusterName = (id: string) => clusters.find(c => c.id === id)?.name ?? id

    return [
      ...PAGES.filter(p => m(p.label) || m(p.sub)).map(p => ({ kind: 'page' as const, entry: p })),
      ...vms.filter(v => m(v.name) || m(String(v.vmid)) || m(v.node) || m(clusterName(v.cluster_id))).slice(0, 6).map(v => ({ kind: 'vm' as const, vm: v, clusterName: clusterName(v.cluster_id) })),
      ...certs.filter(c => m(c.name) || m(c.domain)).slice(0, 4).map(c => ({ kind: 'ssl' as const, cert: c })),
      ...sshKeys.filter(k => m(k.name) || m(k.username) || m(k.vm_name)).slice(0, 4).map(k => ({ kind: 'ssh' as const, key: k })),
      ...runbooks.filter(r => m(r.title) || m(r.category) || m(r.tags)).slice(0, 4).map(r => ({ kind: 'runbook' as const, rb: r })),
      ...drPlans.filter(p => m(p.name) || m(p.description)).slice(0, 3).map(p => ({ kind: 'dr' as const, plan: p })),
    ]
  }, [query, vms, certs, sshKeys, runbooks, drPlans, clusters])

  useEffect(() => { setActiveIdx(i => Math.min(i, Math.max(0, results.length - 1))) }, [results.length])

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { close(); return }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIdx(i => (i + 1) % results.length) }
    if (e.key === 'ArrowUp')   { e.preventDefault(); setActiveIdx(i => (i - 1 + results.length) % results.length) }
    if (e.key === 'Enter' && results[activeIdx]) executeResult(results[activeIdx])
  }

  const executeResult = (r: SearchResult) => {
    const paths: Record<string, string> = { vm: '/vms', ssl: '/ssl-certs', ssh: '/ssh-keys', runbook: '/runbooks', dr: '/dr-plans' }
    if (r.kind === 'page') navigate(r.entry.path)
    else navigate(paths[r.kind] ?? '/')
    close()
  }

  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-idx="${activeIdx}"]`) as HTMLElement
    el?.scrollIntoView({ block: 'nearest' })
  }, [activeIdx])

  if (!commandPaletteOpen) return null

  // Sections
  type SectionKey = 'page' | 'vm' | 'ssl' | 'ssh' | 'runbook' | 'dr'
  const SECTIONS: { kind: SectionKey; label: string }[] = [
    { kind: 'page',    label: 'Pages' },
    { kind: 'vm',      label: 'VMs & LXC' },
    { kind: 'ssl',     label: 'Certificats SSL' },
    { kind: 'ssh',     label: 'Clés SSH' },
    { kind: 'runbook', label: 'Runbooks' },
    { kind: 'dr',      label: 'Plans DR' },
  ]
  const firstOf = (k: SectionKey) => results.findIndex(r => r.kind === k)

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4"
      style={{ backgroundColor: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(4px)' }}
      onMouseDown={e => { if (e.target === e.currentTarget) close() }}
    >
      <div className="w-full max-w-2xl rounded-2xl overflow-hidden shadow-2xl"
        style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
        {/* Input */}
        <div className="flex items-center gap-3 px-4 py-3" style={{ borderBottom: '1px solid #2a2a4a' }}>
          <Search size={16} className="text-gray-500 flex-shrink-0" />
          <input ref={inputRef} value={query} onChange={e => { setQuery(e.target.value); setActiveIdx(0) }}
            onKeyDown={handleKeyDown}
            placeholder="VMs, runbooks, SSL, clés SSH, plans DR…"
            className="flex-1 bg-transparent text-gray-100 text-sm placeholder:text-gray-600 outline-none" />
          {loading && <Loader2 size={14} className="text-gray-500 animate-spin flex-shrink-0" />}
          <kbd className="text-[10px] text-gray-600 px-1.5 py-0.5 rounded flex-shrink-0"
            style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}>ESC</kbd>
        </div>

        {/* Résultats */}
        <div ref={listRef} className="overflow-y-auto" style={{ maxHeight: '420px' }}>
          {unread.length > 0 && (
            <div role="alert" className="mx-3 mt-3 px-3 py-2 rounded-lg text-xs text-yellow-200 bg-yellow-900/20 border border-yellow-500/30">
              Recherche incomplète, non lu : {unread.join(' ; ')}
            </div>
          )}
          {results.length === 0 && (
            <p className="text-center text-gray-500 text-sm py-10">Aucun résultat pour « {query} »</p>
          )}
          {results.map((result, idx) => {
            const isActive = idx === activeIdx
            const section = SECTIONS.find(s => s.kind === result.kind)
            const showHeader = firstOf(result.kind as SectionKey) === idx && section != null

            return (
              <div key={idx}>
                {showHeader && (
                  <p className="px-4 pt-3 pb-1 text-[11px] font-semibold text-gray-600 uppercase tracking-wider"
                    style={{ borderTop: idx > 0 ? '1px solid #2a2a4a' : undefined }}>
                    {section!.label}
                  </p>
                )}
                <button data-idx={idx} onClick={() => executeResult(result)} onMouseEnter={() => setActiveIdx(idx)}
                  className={clsx('w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors text-sm',
                    isActive ? 'bg-harmony-500/15' : 'hover:bg-[#1a1a2e]')}>

                  {result.kind === 'page' && (
                    <>
                      <span className={clsx('flex-shrink-0', isActive ? 'text-harmony-400' : 'text-gray-500')}>{result.entry.icon}</span>
                      <span className="flex-1 min-w-0">
                        <span className={clsx('block font-medium', isActive ? 'text-white' : 'text-gray-200')}>{result.entry.label}</span>
                        <span className="block text-xs text-gray-500 truncate">{result.entry.sub}</span>
                      </span>
                    </>
                  )}

                  {result.kind === 'vm' && (
                    <>
                      <span className={clsx('flex-shrink-0', result.vm.type === 'qemu' ? 'text-blue-400' : 'text-harmony-400')}><Box size={15} /></span>
                      <span className="flex-1 min-w-0">
                        <span className={clsx('block font-medium', isActive ? 'text-white' : 'text-gray-200')}>{result.vm.name}</span>
                        <span className="flex items-center gap-2 text-xs text-gray-500 mt-0.5">
                          <span className="flex items-center gap-1"><Hash size={10} />{result.vm.vmid}</span>
                          <span>{result.vm.node}</span>
                          <span>{result.clusterName}</span>
                        </span>
                      </span>
                      <StatusDot status={result.vm.status} />
                    </>
                  )}

                  {result.kind === 'ssl' && (
                    <>
                      <Shield size={15} className={clsx('flex-shrink-0', isActive ? 'text-harmony-400' : 'text-gray-500')} />
                      <span className="flex-1 min-w-0">
                        <span className={clsx('block font-medium', isActive ? 'text-white' : 'text-gray-200')}>{result.cert.name}</span>
                        <span className="text-xs text-gray-500">{result.cert.domain}</span>
                      </span>
                      <span className={`text-xs font-mono px-2 py-0.5 rounded ${daysUntil(result.cert.expires_at) < 30 ? 'text-red-400 bg-red-400/10' : 'text-emerald-400 bg-emerald-400/10'}`}>
                        J-{Math.max(0, daysUntil(result.cert.expires_at))}
                      </span>
                    </>
                  )}

                  {result.kind === 'ssh' && (
                    <>
                      <Key size={15} className={clsx('flex-shrink-0', isActive ? 'text-harmony-400' : 'text-gray-500')} />
                      <span className="flex-1 min-w-0">
                        <span className={clsx('block font-medium', isActive ? 'text-white' : 'text-gray-200')}>{result.key.name}</span>
                        <span className="text-xs text-gray-500">{result.key.username} · {result.key.vm_name || '—'}</span>
                      </span>
                    </>
                  )}

                  {result.kind === 'runbook' && (
                    <>
                      <BookOpen size={15} className={clsx('flex-shrink-0', isActive ? 'text-harmony-400' : 'text-gray-500')} />
                      <span className="flex-1 min-w-0">
                        <span className={clsx('block font-medium', isActive ? 'text-white' : 'text-gray-200')}>{result.rb.title}</span>
                        <span className="text-xs text-gray-500">{result.rb.category} · {result.rb.tags}</span>
                      </span>
                    </>
                  )}

                  {result.kind === 'dr' && (
                    <>
                      <Shield size={15} className={clsx('flex-shrink-0', isActive ? 'text-harmony-400' : 'text-gray-500')} />
                      <span className="flex-1 min-w-0">
                        <span className={clsx('block font-medium', isActive ? 'text-white' : 'text-gray-200')}>{result.plan.name}</span>
                        <span className="text-xs text-gray-500">RTO {result.plan.rto_minutes}min · {result.plan.priority}</span>
                      </span>
                    </>
                  )}

                  {isActive && (
                    <kbd className="text-[10px] text-gray-600 px-1.5 py-0.5 rounded flex-shrink-0 ml-1"
                      style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}>↵</kbd>
                  )}
                </button>
              </div>
            )
          })}
        </div>

        {/* Footer */}
        <div className="flex items-center gap-4 px-4 py-2 text-[11px] text-gray-600"
          style={{ borderTop: '1px solid #2a2a4a' }}>
          <span><kbd className="font-mono">↑↓</kbd> naviguer</span>
          <span><kbd className="font-mono">↵</kbd> ouvrir</span>
          <span><kbd className="font-mono">esc</kbd> fermer</span>
          <span className="ml-auto opacity-60">VMs · SSL · SSH · Runbooks · DR · Pages</span>
          <span className="font-mono">{results.length}</span>
        </div>
      </div>
    </div>,
    document.body
  )
}
