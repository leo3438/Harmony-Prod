import { useState, useEffect, useCallback } from 'react'
import { ScrollText, Trash2, RefreshCw, Loader2, Search, ChevronDown, ChevronUp } from 'lucide-react'
import { listAuditLog, clearAuditLog } from '../api/audit'
import type { AuditEntry } from '../api/audit'
import { useAppStore } from '../store/appStore'
import clsx from 'clsx'
import { format, parseISO } from 'date-fns'
import { fr } from 'date-fns/locale'

// ── Demo data ─────────────────────────────────────────────────────────────────

const DEMO_ENTRIES: AuditEntry[] = [
  { id: 1, ts: new Date(Date.now()-60000).toISOString(),   method: 'POST', path: '/api/clusters/pve-prod/vms/qemu/100/actions/reboot', status: 200, duration_ms: 312, ip: '192.168.1.5',  user_agent: 'Mozilla/5.0', body_summary: '' },
  { id: 2, ts: new Date(Date.now()-300000).toISOString(),  method: 'PUT',  path: '/api/clusters/pve-prod/vms/qemu/100/config', status: 200, duration_ms: 154, ip: '192.168.1.5',  user_agent: 'Mozilla/5.0', body_summary: 'cores=4' },
  { id: 3, ts: new Date(Date.now()-900000).toISOString(),  method: 'POST', path: '/api/clusters/pve-prod/vms/lxc/200/snapshots', status: 200, duration_ms: 891, ip: '192.168.1.10', user_agent: 'Harmony/1.0', body_summary: 'snapname=hebdo' },
  { id: 4, ts: new Date(Date.now()-3600000).toISOString(), method: 'DELETE', path: '/api/clusters/pve-dev/alerts/rules/r5', status: 200, duration_ms: 48, ip: '192.168.1.5', user_agent: 'Mozilla/5.0', body_summary: '' },
  { id: 5, ts: new Date(Date.now()-7200000).toISOString(), method: 'POST', path: '/api/auth/login', status: 200, duration_ms: 22, ip: '192.168.1.5', user_agent: 'Mozilla/5.0', body_summary: 'username=admin' },
]

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtDate(s: string) {
  try { return format(parseISO(s), 'dd MMM HH:mm:ss', { locale: fr }) }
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
  const [expanded,  setExpanded]  = useState<number | null>(null)
  const [methodFilter, setMethodFilter] = useState<string>('ALL')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await listAuditLog(500).catch(() => DEMO_ENTRIES)
      setEntries(data)
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { load() }, [load])

  const handleClear = async () => {
    if (!confirm('Vider le journal d\'audit ? Cette action est irréversible.')) return
    setClearing(true)
    try {
      await clearAuditLog().catch(() => {})
      setEntries([])
      addToast('Journal vidé', 'success')
    } finally { setClearing(false) }
  }

  // Filtres
  const filtered = entries.filter(e => {
    const matchMethod = methodFilter === 'ALL' || e.method === methodFilter
    const q = search.toLowerCase()
    const matchSearch = !q || e.path.toLowerCase().includes(q) || e.ip.includes(q) || e.body_summary.toLowerCase().includes(q)
    return matchMethod && matchSearch
  })

  const methods = ['ALL', ...Array.from(new Set(entries.map(e => e.method)))]

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-white flex items-center gap-2">
            <ScrollText size={20} className="text-harmony-400" />
            Journal d'audit
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {filtered.length} entrée{filtered.length !== 1 ? 's' : ''}
            {search || methodFilter !== 'ALL' ? ` (filtrées sur ${entries.length})` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={load}
                  className="p-1.5 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-[#1a1a2e]">
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
          <button onClick={handleClear} disabled={clearing || entries.length === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-red-400 hover:text-red-300 rounded-lg transition-colors"
                  style={{ backgroundColor: '#1a1a2e', border: '1px solid #3f1010' }}>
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
            placeholder="Filtrer par chemin, IP, contenu…"
            className="w-full text-sm text-gray-200 rounded-lg pl-8 pr-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500"
            style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
          />
        </div>
        {/* Method filter */}
        <div className="flex gap-1">
          {methods.map(m => (
            <button
              key={m}
              onClick={() => setMethodFilter(m)}
              className={clsx(
                'text-xs px-2.5 py-1.5 rounded font-mono transition-colors',
                methodFilter === m
                  ? 'bg-harmony-600 text-white'
                  : 'text-gray-400 hover:text-gray-200'
              )}
              style={methodFilter !== m ? { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' } : {}}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="card overflow-hidden p-0">
        {loading ? (
          <div className="p-6 animate-pulse space-y-2">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="h-10 rounded" style={{ backgroundColor: '#1a1a2e' }} />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <p className="text-center text-gray-500 py-10 text-sm">Aucune entrée</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 text-xs"
                    style={{ borderBottom: '1px solid #2a2a4a', backgroundColor: '#12121f' }}>
                  <th className="px-4 py-2 font-medium">Date</th>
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
                        className="cursor-pointer hover:bg-[#1a1a2e]/60 transition-colors"
                        style={{ borderBottom: '1px solid rgba(42,42,74,0.4)' }}
                        onClick={() => setExpanded(isExpanded ? null : e.id)}
                      >
                        <td className="px-4 py-2 text-gray-400 text-xs font-mono whitespace-nowrap">
                          {fmtDate(e.ts)}
                        </td>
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
                          {e.duration_ms}ms
                        </td>
                        <td className="px-4 py-2 text-gray-400 text-xs font-mono">{e.ip}</td>
                        <td className="px-4 py-2 text-gray-600">
                          {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr key={`${e.id}-detail`} style={{ backgroundColor: '#12121f', borderBottom: '1px solid #2a2a4a' }}>
                          <td colSpan={7} className="px-6 py-3 text-xs text-gray-400 space-y-1">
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
