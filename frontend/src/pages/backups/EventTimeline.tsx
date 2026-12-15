import { useState, useEffect, useCallback, type ReactNode } from 'react'
import { Play, Wrench, ArrowRight, HardDrive, Camera, ChevronDown } from '../../components/ui/icon'
import { getTimeline, type TimelineEvent, type TimelineType } from '../../api/backups/timeline'
import { errorMessage } from '../../api/errors'
import { formatDistanceToNow, parseISO, isToday, isYesterday, differenceInDays } from '../../utils/dateHelpers'
import { Header } from '../../components/layout/Header'
import { LoadError } from '../../components/ui/LoadError'
import { Segmented } from '../../components/ui/Segmented'
import { useAppStore } from '../../store/appStore'

type Filter = 'all' | TimelineType
type Period = '24h' | '7d' | '30d'

const KINDS: Record<TimelineType, { icon: ReactNode; label: string }> = {
  vm_action:   { icon: <Play size={12} />,       label: 'Machines' },
  snapshot:    { icon: <Camera size={12} />,     label: 'Snapshots' },
  backup:      { icon: <HardDrive size={12} />,  label: 'Sauvegardes' },
  migration:   { icon: <ArrowRight size={12} />, label: 'Migrations' },
  maintenance: { icon: <Wrench size={12} />,     label: 'Maintenances' },
}
const FILTERS: Filter[] = ['all', 'vm_action', 'snapshot', 'backup', 'migration', 'maintenance']
const PERIODS: { value: Period; label: string; days: number }[] = [
  { value: '24h', label: '24 heures', days: 1 },
  { value: '7d', label: '7 jours', days: 7 },
  { value: '30d', label: '30 jours', days: 30 },
]
const PAGE_SIZE = 50

function dayLabel(date: Date): string {
  if (isToday(date)) return "Aujourd'hui"
  if (isYesterday(date)) return 'Hier'
  const days = differenceInDays(new Date(), date)
  return `Il y a ${days} jour${days > 1 ? 's' : ''}`
}

function groupByDay(events: TimelineEvent[]) {
  const groups = new Map<string, TimelineEvent[]>()
  for (const event of events) {
    const label = dayLabel(parseISO(event.ts))
    groups.set(label, [...(groups.get(label) ?? []), event])
  }
  return [...groups.entries()]
}

function Event({ event }: { event: TimelineEvent }) {
  const failed = event.severity === 'error'
  const where = [event.cluster_name, event.node].filter(Boolean).join(' · ')
  return (
    <li className="flex gap-3 px-4 py-3" style={{ borderTop: '1px solid var(--line)' }}>
      <span className="mt-0.5 w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0"
            style={{ background: failed ? 'var(--errT)' : 'var(--accT)', color: failed ? 'var(--err)' : 'var(--acc)' }}>
        {KINDS[event.type]?.icon}
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-sm" style={{ color: 'var(--ink)' }}>{event.title}</p>
        <p className="text-sm" style={{ color: failed ? 'var(--err)' : 'var(--mut)' }}>
          {[event.description, where].filter(Boolean).join(' · ')}
        </p>
      </div>
      <time dateTime={event.ts} className="text-sm whitespace-nowrap" style={{ color: 'var(--mut)' }}
            title={parseISO(event.ts).toLocaleString('fr-FR')}>
        {formatDistanceToNow(parseISO(event.ts))}
      </time>
    </li>
  )
}

export default function EventTimeline() {
  const [events, setEvents] = useState<TimelineEvent[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [period, setPeriod] = useState<Period>('7d')
  const [shown, setShown] = useState(PAGE_SIZE)
  const cluster = useAppStore(s => s.selectedCluster)

  const load = useCallback(async () => {
    setLoading(true)
    const since = new Date()
    since.setDate(since.getDate() - (PERIODS.find(p => p.value === period)?.days ?? 7))
    try {
      setEvents(await getTimeline({ limit: 200, since: since.toISOString(), cluster_id: cluster ?? undefined }))
      setShown(PAGE_SIZE)
      setError(null)
    } catch (e) {
      setEvents([])
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [period, cluster])

  useEffect(() => { load() }, [load])

  const filtered = filter === 'all' ? events : events.filter(e => e.type === filter)
  const visible = filtered.slice(0, shown)

  return (
    <div className="flex flex-col h-full">
      <Header title="Chronologie des événements"
        subtitle="Les actions faites depuis Harmony. Le détail de chaque requête est dans le journal d'audit."
        onRefresh={load} loading={loading} />
      <div className="px-4 md:px-6 pt-4 pb-16 flex-1 overflow-auto space-y-6">
        <div className="flex items-center gap-3 flex-wrap">
          <Segmented label="Type" value={filter} onChange={setFilter}
            options={FILTERS.map(f => ({ value: f, label: f === 'all' ? 'Tous' : KINDS[f].label }))} />
          <Segmented label="Période" value={period} onChange={setPeriod} options={PERIODS} />
        </div>

        <LoadError message={error} />

        {loading ? (
          <div className="card p-6 animate-pulse space-y-2">
            {[...Array(5)].map((_, i) => <div key={i} className="h-10 rounded" style={{ backgroundColor: 'var(--hov)' }} />)}
          </div>
        ) : !error && filtered.length === 0 ? (
          <p className="text-center text-sm py-10" style={{ color: 'var(--mut)' }}>Aucun événement sur cette période</p>
        ) : groupByDay(visible).map(([day, list]) => (
          <section key={day} aria-label={day}>
            <h2 className="text-sm font-medium mb-2" style={{ color: 'var(--mut)' }}>{day}</h2>
            <ul className="card p-0 overflow-hidden [&>li:first-child]:border-t-0">
              {list.map(event => <Event key={event.id} event={event} />)}
            </ul>
          </section>
        ))}

        {filtered.length > visible.length && (
          <div className="flex justify-center">
            <button onClick={() => setShown(n => n + PAGE_SIZE)} className="btn">
              <ChevronDown size={14} /> Voir plus ({filtered.length - visible.length} restants)
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
