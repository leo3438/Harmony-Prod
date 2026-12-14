import { Segmented } from '../components/ui/Segmented'
import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useState, useEffect, useCallback } from 'react'
import { ScrollText, Trash2, RefreshCw, Loader2, Search, ChevronDown, ChevronUp } from '../components/ui/icon'
import { listAuditLog, clearAuditLog } from '../api/audit'
import type { AuditEntry } from '../api/audit'
import { useAppStore } from '../store/appStore'
import clsx from 'clsx'
import { format, parseISO } from 'date-fns'
import { fr } from 'date-fns/locale'

// ── Helpers ───────────────────────────────────────────────────────────────────

// The server stores UTC, without saying so
function fmtDate(s: string) {
  try { return format(parseISO(`${s.replace(' ', 'T')}Z`), 'dd MMM HH:mm:ss', { locale: fr }) }
  catch { return s }
}

function StatusBadge({ status }: { status: number }) {
  const ok = status >= 200 && status < 300
  return (
    <span className={clsx(
      'text-[11px] font-mono px-1.5 py-0.5 rounded',
      ok ? 'bg-emerald-900/40 text-emerald-300' : 'bg-red-900/40 text-red-300'
    )}>
      {status}
    </span>
  )
}

function MethodBadge({ method }: { method: string }) {
  const colors: Record<string, string> = {
    GET:    'bg-blue-900/40 text-blue-300',
    POST:   'bg-emerald-900/40 text-emerald-300',
    PUT:    'bg-yellow-900/40 text-yellow-300',
    PATCH:  'bg-yellow-900/40 text-yellow-300',
    DELETE: 'bg-red-900/40 text-red-300',
    SSH:    'bg-purple-900/40 text-purple-300',
    VNC:    'bg-purple-900/40 text-purple-300',
  }
  return (
    <span className={clsx('text-[11px] font-mono font-bold px-1.5 py-0.5 rounded w-14 text-center inline-block',
      colors[method] ?? 'bg-gray-900/40 text-gray-300')}>
      {method}
    </span>
  )
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function Audit() {
  const addToast = useAppStore(s => s.addToast)
  const [entries,   setEntries]   = useState<AuditEntry[]>([])
  const [loading,   setLoading]   = useState(true)
  const [clearing,  setClearing]  = useState(false)
  const [search,    setSearch]    = useState('')
  const [error, setError] = useState<string | null>(null)
  const [expanded,  setExpanded]  = useState<number | null>(null)
  const [methodFilter, setMethodFilter] = useState<string>('ALL')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setEntries(await listAuditLog(500))
      setError(null)
    } catch (e) {
      setEntries([])
      setError(errorMessage(e))
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { load() }, [load])

  const handleClear = async () => {
    if (!confirm('Vider le journal d\'audit ? Cette action est irréversible.')) return
    setClearing(true)
    try {
      await clearAuditLog()
      setEntries([])
      addToast('Journal vidé', 'success')
    } catch (e) {
      addToast(`Journal non vidé : ${errorMessage(e)}`, 'error')
    } finally { setClearing(false) }
  }

  // Filtres
  const filtered = entries.filter(e => {
    const matchMethod = methodFilter === 'ALL' || e.method === methodFilter
    const q = search.toLowerCase()
    const matchSearch = !q || e.path.toLowerCase().includes(q) || e.ip.includes(q) || (e.username ?? '').toLowerCase().includes(q) || e.body_summary.toLowerCase().includes(q)
    return matchMethod && matchSearch
  })

  const methods = ['ALL', ...Array.from(new Set(entries.map(e => e.method)))]

  return (
    <div className="px-4 pt-5 pb-16 md:px-6 md:pt-8 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-[22px] md:text-[26px] font-semibold flex items-center gap-2" style={{ margin: 0, color: 'var(--ink)' }}>
            Journal d'audit
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {filtered.length} entrée{filtered.length !== 1 ? 's' : ''}
            {search || methodFilter !== 'ALL' ? ` (filtrées sur ${entries.length})` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={load}
                  className="p-1.5 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-[var(--hov)]">
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
          <button onClick={handleClear} disabled={clearing || entries.length === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-red-400 hover:text-red-300 rounded-lg transition-colors"
                  style={{ backgroundColor: 'var(--hov)', border: '1px solid color-mix(in srgb, var(--err) 30%, transparent)' }}>
            {clearing ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
            Vider
          </button>
        </div>
      </div>

      {/* Filtres */}
      <div className="flex items-center gap-3 flex-wrap">
        {/* Recherche */}
        <div className="relative flex-1 min-w-48">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Filtrer par utilisateur, chemin, IP, contenu…"
            className="field w-full pl-8 pr-3"
          />
        </div>
        {/* Method filter */}
          <Segmented label="Méthode" value={methodFilter} onChange={setMethodFilter} options={methods.map(m => ({ value: m, label: m === 'ALL' ? 'Toutes' : m }))} />
      </div>

      <LoadError message={error} />

      {/* Table */}
      <div className="card overflow-hidden p-0">
        {loading ? (
          <div className="p-6 animate-pulse space-y-2">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="h-10 rounded" style={{ backgroundColor: 'var(--hov)' }} />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <p className="text-center text-gray-500 py-10 text-sm">Aucune entrée</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 text-xs"
                    style={{ borderBottom: '1px solid var(--line)', backgroundColor: 'var(--side)' }}>
                  <th className="px-4 py-2 font-medium">Date</th>
                  <th className="px-4 py-2 font-medium">Utilisateur</th>
                  <th className="px-4 py-2 font-medium">Méthode</th>
                  <th className="px-4 py-2 font-medium">Chemin</th>
                  <th className="px-4 py-2 font-medium">Statut</th>
                  <th className="px-4 py-2 font-medium">Durée</th>
                  <th className="px-4 py-2 font-medium">IP</th>
                  <th className="px-4 py-2 font-medium w-8" />
                </tr>
              </thead>
              <tbody>
                {filtered.map(e => {
                  const isExpanded = expanded === e.id
                  return (
                    <>
                      <tr
                        key={e.id}
                        className="cursor-pointer hover:bg-[var(--hov)]/60 transition-colors"
                        style={{ borderBottom: '1px solid color-mix(in srgb, var(--line) 40%, transparent)' }}
                        onClick={() => setExpanded(isExpanded ? null : e.id)}
                      >
                        <td className="px-4 py-2 text-gray-400 text-xs font-mono whitespace-nowrap">
                          {fmtDate(e.ts)}
                        </td>
                        <td className="px-4 py-2 text-gray-300 text-xs">{e.username || ''}</td>
                        <td className="px-4 py-2">
                          <MethodBadge method={e.method} />
                        </td>
                        <td className="px-4 py-2 text-gray-300 font-mono text-xs truncate max-w-xs" title={e.path}>
                          {e.path}
                        </td>
                        <td className="px-4 py-2">
                          <StatusBadge status={e.status} />
                        </td>
                        <td className="px-4 py-2 text-gray-400 text-xs font-mono">
                          {['SSH', 'VNC'].includes(e.method) ? '' : `${e.duration_ms}ms`}
                        </td>
                        <td className="px-4 py-2 text-gray-400 text-xs font-mono">{e.ip}</td>
                        <td className="px-4 py-2 text-gray-600">
                          {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr key={`${e.id}-detail`} style={{ backgroundColor: 'var(--side)', borderBottom: '1px solid var(--line)' }}>
                          <td colSpan={8} className="px-6 py-3 text-xs text-gray-400 space-y-1">
                            <div><span className="text-gray-500">User-Agent : </span>{e.user_agent}</div>
                            {e.body_summary && (
                              <div><span className="text-gray-500">Corps : </span>
                                <code className="font-mono text-harmony-300">{e.body_summary}</code>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
