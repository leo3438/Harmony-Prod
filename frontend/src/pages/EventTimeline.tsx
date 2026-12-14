import { tint } from '../theme/colors'
import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useState, useEffect, useCallback, type ReactNode } from 'react'
import {
  Clock, Play, AlertTriangle, Wrench, Terminal, ArrowRight,
  HardDrive, Camera, Loader2, ChevronDown, RefreshCw
} from '../components/ui/icon'
import { getTimeline } from '../api/timeline'
import type { TimelineEvent } from '../api/timeline'
import { formatDistanceToNow, parseISO, isToday, isYesterday, differenceInDays } from '../utils/dateHelpers'

type Filter = 'all' | 'alert' | 'vm_action' | 'maintenance' | 'migration'
type Period = '24h' | '7d' | '30d'

const EVENT_CONFIG: Record<string, { icon: ReactNode; color: string; label: string }> = {
  vm_action:   { icon: <Play size={12} />,           color: 'var(--ok)', label: 'Action VM'   },
  alert:       { icon: <AlertTriangle size={12} />,  color: 'var(--warn)', label: 'Alerte'       },
  maintenance: { icon: <Wrench size={12} />,         color: 'var(--acc)', label: 'Maintenance'  },
  postinstall: { icon: <Terminal size={12} />,       color: 'var(--acc)', label: 'Post-install' },
  migration:   { icon: <ArrowRight size={12} />,     color: 'var(--acc)', label: 'Migration'    },
  backup:      { icon: <HardDrive size={12} />,      color: 'var(--acc)', label: 'Backup'       },
  snapshot:    { icon: <Camera size={12} />,         color: 'var(--acc)', label: 'Snapshot'     },
}

const SEVERITY_COLORS: Record<string, string> = {
  success: 'text-emerald-400 bg-emerald-900/30 border-emerald-900/60',
  warning: 'text-yellow-400 bg-yellow-900/30 border-yellow-900/60',
  error:   'text-red-400 bg-red-900/30 border-red-900/60',
  info:    'text-blue-400 bg-blue-900/30 border-blue-900/60',
}

function groupByDate(events: TimelineEvent[]): Array<{ label: string; events: TimelineEvent[] }> {
  const groups: Map<string, TimelineEvent[]> = new Map()
  for (const evt of events) {
    let dt: Date
    try { dt = parseISO(evt.ts) } catch { dt = new Date() }
    let label: string
    if (isToday(dt)) label = "Aujourd'hui"
    else if (isYesterday(dt)) label = 'Hier'
    else {
      const diff = differenceInDays(new Date(), dt)
      label = `Il y a ${diff} jour${diff > 1 ? 's' : ''}`
    }
    if (!groups.has(label)) groups.set(label, [])
    groups.get(label)!.push(evt)
  }
  return Array.from(groups.entries()).map(([label, evts]) => ({ label, events: evts }))
}

export default function EventTimeline() {
  const [events, setEvents]       = useState<TimelineEvent[]>([])
  const [loading, setLoading]     = useState(false)
  const [filter, setFilter]       = useState<Filter>('all')
  const [period, setPeriod]       = useState<Period>('7d')
  const [page, setPage]           = useState(0)
  const PAGE_SIZE = 50

  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const sinceMap: Record<Period, number> = { '24h': 1, '7d': 7, '30d': 30 }
    const sinceDate = new Date()
    sinceDate.setDate(sinceDate.getDate() - sinceMap[period])
    try {
      const data = await getTimeline({ limit: 200, since: sinceDate.toISOString() })
      setEvents(data)
      setPage(0)
      setError(null)
    } catch (e) {
      setEvents([])
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [period])

  useEffect(() => { load() }, [load])

  const filtered = filter === 'all' ? events : events.filter(e => e.type === filter)
  const visible  = filtered.slice(0, (page + 1) * PAGE_SIZE)
  const hasMore  = filtered.length > visible.length
  const groups   = groupByDate(visible)

  return (
    <div className="px-4 pt-5 pb-16 md:px-6 md:pt-8 flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4" style={{ borderBottom: '1px solid var(--line)' }}>
        <div className="flex items-center gap-3">
          <Clock size={20} className="text-harmony-400" />
          <h1 className="text-[22px] md:text-[26px] font-semibold flex items-center gap-2" style={{ margin: 0, color: 'var(--ink)' }}>Timeline des événements</h1>
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="flex items-center gap-2 text-sm text-gray-400 hover:text-white transition-colors"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          Actualiser
        </button>
      </div>

      {/* Filtres */}
      <div className="flex flex-wrap gap-2 px-6 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
        {/* Type filter */}
        <div className="flex gap-1">
          {(['all', 'alert', 'vm_action', 'maintenance', 'migration'] as Filter[]).map(f => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                filter === f
                  ? 'bg-harmony-500/20 text-harmony-400 border border-harmony-500/40'
                  : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
              }`}
            >
              {f === 'all' ? 'Tous' : f === 'vm_action' ? 'Actions VM' : f.charAt(0).toUpperCase() + f.slice(1) + 's'}
            </button>
          ))}
        </div>

        <div className="flex-1" />

        {/* Période */}
        <div className="flex gap-1">
          {(['24h', '7d', '30d'] as Period[]).map(p => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className={`px-3 py-1.5 rounded-lg text-xs transition-colors ${
                period === p
                  ? 'bg-harmony-500/20 text-harmony-400 border border-harmony-500/40'
                  : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
              }`}
            >
              {p === '24h' ? 'Dernières 24h' : p === '7d' ? '7 jours' : '30 jours'}
            </button>
          ))}
        </div>
      </div>

      {/* Timeline */}
      <div className="flex-1 overflow-auto p-6">
        <LoadError message={error} />
        {loading && (
          <div className="flex items-center gap-3 text-gray-400 py-8 justify-center">
            <Loader2 size={18} className="animate-spin" />
            Chargement des événements…
          </div>
        )}

        {!loading && !error && filtered.length === 0 && (
          <div className="text-center py-16 text-gray-500">
            <Clock size={32} className="mx-auto mb-3 opacity-30" />
            <p>Aucun événement trouvé</p>
          </div>
        )}

        {!loading && groups.length > 0 && (
          <div className="space-y-6">
            {groups.map(group => (
              <div key={group.label}>
                {/* Séparateur de date */}
                <div className="flex items-center gap-3 mb-3">
                  <div className="flex-1 h-px" style={{ backgroundColor: 'var(--line)' }} />
                  <span className="text-xs font-medium text-gray-500 px-2">{group.label}</span>
                  <div className="flex-1 h-px" style={{ backgroundColor: 'var(--line)' }} />
                </div>

                {/* Événements du groupe */}
                <div className="relative">
                  {/* Ligne verticale */}
                  <div
                    className="absolute left-4 top-0 bottom-0 w-px"
                    style={{ backgroundColor: 'var(--line)' }}
                  />

                  <div className="space-y-3">
                    {group.events.map(evt => {
                      const cfg = EVENT_CONFIG[evt.type] ?? EVENT_CONFIG['vm_action']
                      const severityCls = SEVERITY_COLORS[evt.severity ?? 'info'] ?? SEVERITY_COLORS['info']

                      let relTime = ''
                      try { relTime = formatDistanceToNow(parseISO(evt.ts)) } catch { relTime = '' }

                      return (
                        <div key={evt.id} className="flex gap-4 pl-2">
                          {/* Icône */}
                          <div
                            className="relative z-10 w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 mt-1"
                            style={{ backgroundColor: `${tint(cfg.color, '20')}`, border: `1.5px solid ${cfg.color}`, color: cfg.color }}
                          >
                            {cfg.icon}
                          </div>

                          {/* Contenu */}
                          <div
                            className="flex-1 rounded-lg px-4 py-3 space-y-1"
                            style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-sm font-medium text-white">{evt.title}</p>
                              <div className="flex items-center gap-2 flex-shrink-0">
                                <span className={`text-[10px] px-1.5 py-0.5 rounded border ${severityCls}`}>
                                  {evt.severity ?? 'info'}
                                </span>
                                <span
                                  className="text-[10px] px-1.5 py-0.5 rounded"
                                  style={{ backgroundColor: `${tint(cfg.color, '15')}`, color: cfg.color }}
                                >
                                  {cfg.label}
                                </span>
                              </div>
                            </div>

                            {evt.description && (
                              <p className="text-xs text-gray-400">{evt.description}</p>
                            )}

                            <div className="flex items-center gap-3 text-[10px] text-gray-600">
                              {evt.cluster_id && <span>{evt.cluster_id}</span>}
                              {evt.node && <span>· {evt.node}</span>}
                              {evt.vmid && <span>· VM {evt.vmid}</span>}
                              <span className="ml-auto">{relTime}</span>
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            ))}

            {/* Charger plus */}
            {hasMore && (
              <div className="flex justify-center pt-2">
                <button
                  onClick={() => setPage(p => p + 1)}
                  className="flex items-center gap-2 text-sm text-gray-400 hover:text-white transition-colors px-4 py-2 rounded-lg hover:bg-white/5"
                >
                  <ChevronDown size={14} />
                  Charger plus ({filtered.length - visible.length} restants)
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
