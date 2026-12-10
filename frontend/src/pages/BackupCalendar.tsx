import { errorMessage } from '../api/errors'
import { LoadError } from '../components/ui/LoadError'
import { useState, useEffect, useCallback } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react'
import { getBackupCalendar } from '../api/backupCalendar'
import type { CalendarEntry } from '../api/backupCalendar'
import { useAppStore } from '../store/appStore'

const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim']
const MONTH_NAMES = [
  'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre',
]

function fmtBytes(bytes: number): string {
  if (!bytes) return ''
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} Go`
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(0)} Mo`
  return `${(bytes / 1e3).toFixed(0)} Ko`
}

export default function BackupCalendar() {
  const clusters = useAppStore(s => s.clusters)
  const [selectedCluster, setSelectedCluster] = useState<string>('')
  const [year,  setYear]  = useState(() => new Date().getFullYear())
  const [month, setMonth] = useState(() => new Date().getMonth()) // 0-indexed
  const [entries, setEntries] = useState<{ scheduled: CalendarEntry[]; executed: CalendarEntry[] }>({ scheduled: [], executed: [] })
  const [loading, setLoading] = useState(false)
  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const monthStr = `${year}-${String(month + 1).padStart(2, '0')}`

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await getBackupCalendar(selectedCluster || undefined, monthStr)
      setEntries(data)
      setError(data.errors?.join(' ; ') || null)
    } catch (e) {
      setEntries({ scheduled: [], executed: [] })
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [selectedCluster, monthStr])

  useEffect(() => { load() }, [load])

  const prevMonth = () => {
    if (month === 0) { setYear(y => y - 1); setMonth(11) }
    else setMonth(m => m - 1)
    setSelectedDay(null)
  }

  const nextMonth = () => {
    if (month === 11) { setYear(y => y + 1); setMonth(0) }
    else setMonth(m => m + 1)
    setSelectedDay(null)
  }

  // Build calendar grid
  const firstDay = new Date(year, month, 1).getDay()
  // Convert Sunday=0 to Monday=0
  const startOffset = (firstDay === 0 ? 6 : firstDay - 1)
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const totalCells  = Math.ceil((startOffset + daysInMonth) / 7) * 7

  const allEntries = [...entries.executed, ...entries.scheduled]

  const entriesForDay = (dateStr: string) =>
    allEntries.filter(e => e.date === dateStr)

  const selectedEntries = selectedDay ? entriesForDay(selectedDay) : []

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <div className="flex items-center gap-3">
          <CalendarDays size={20} className="text-harmony-400" />
          <h1 className="text-lg font-semibold text-white">Calendrier des backups</h1>
        </div>

        {/* Cluster selector */}
        <select
          value={selectedCluster}
          onChange={e => setSelectedCluster(e.target.value)}
          className="text-sm text-gray-300 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-harmony-500"
          style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
        >
          <option value="">Tous les clusters</option>
          {clusters.map(c => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-6 max-w-4xl">
        <LoadError message={error} />
        {/* Navigation mois */}
        <div className="flex items-center justify-between">
          <button
            onClick={prevMonth}
            className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-white/5 transition-colors"
          >
            <ChevronLeft size={18} />
          </button>

          <h2 className="text-lg font-semibold text-white">
            {MONTH_NAMES[month]} {year}
          </h2>

          <button
            onClick={nextMonth}
            className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-white/5 transition-colors"
          >
            <ChevronRight size={18} />
          </button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-3 py-12 text-gray-400">
            <Loader2 size={18} className="animate-spin" />
            Chargement…
          </div>
        ) : (
          <>
            {/* Grille calendrier */}
            <div className="card overflow-hidden p-0">
              {/* En-têtes */}
              <div className="grid grid-cols-7" style={{ borderBottom: '1px solid #2a2a4a' }}>
                {WEEKDAYS.map(d => (
                  <div
                    key={d}
                    className="text-center text-xs font-medium text-gray-500 py-2"
                  >
                    {d}
                  </div>
                ))}
              </div>

              {/* Cellules */}
              <div className="grid grid-cols-7">
                {Array.from({ length: totalCells }, (_, i) => {
                  const dayNum = i - startOffset + 1
                  const isValid = dayNum >= 1 && dayNum <= daysInMonth
                  const dateStr = isValid
                    ? `${year}-${String(month + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`
                    : ''
                  const dayEntries = isValid ? entriesForDay(dateStr) : []
                  const executed = dayEntries.filter(e => e.type === 'executed')
                  const successful = executed.filter(e => e.status === 'success')
                  const failed = executed.filter(e => e.status === 'error')
                  const planned = dayEntries.filter(e => e.type === 'planned')
                  const isSelected = selectedDay === dateStr
                  const isToday = dateStr === new Date().toISOString().slice(0, 10)

                  return (
                    <div
                      key={i}
                      onClick={() => isValid && setSelectedDay(isSelected ? null : dateStr)}
                      className={`min-h-[56px] p-1 transition-colors ${
                        isValid ? 'cursor-pointer hover:bg-white/5' : ''
                      } ${isSelected ? 'bg-harmony-900/30' : ''}`}
                      style={{ borderRight: (i + 1) % 7 !== 0 ? '1px solid #2a2a4a' : 'none', borderBottom: '1px solid #2a2a4a' }}
                    >
                      {isValid && (
                        <>
                          <div className={`text-xs font-medium mb-1 w-5 h-5 flex items-center justify-center rounded-full ${
                            isToday ? 'bg-harmony-500 text-white' : 'text-gray-400'
                          }`}>
                            {dayNum}
                          </div>
                          <div className="flex flex-wrap gap-0.5">
                            {successful.length > 0 && (
                              <span
                                className="w-2 h-2 rounded-full"
                                style={{ backgroundColor: '#10b981' }}
                                title={`${successful.length} backup(s) réussi(s)`}
                              />
                            )}
                            {failed.length > 0 && (
                              <span
                                className="w-2 h-2 rounded-full"
                                style={{ backgroundColor: '#ef4444' }}
                                title={`${failed.length} backup(s) échoué(s)`}
                              />
                            )}
                            {planned.length > 0 && (
                              <span
                                className="w-2 h-2 rounded-full"
                                style={{ border: '1.5px solid #3b82f6' }}
                                title={`${planned.length} backup(s) planifié(s)`}
                              />
                            )}
                            {dayEntries.length > 3 && (
                              <span className="text-[9px] text-gray-500">{dayEntries.length}</span>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Légende */}
            <div className="flex items-center gap-6 text-xs text-gray-400">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: '#10b981' }} />
                Réussi
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: '#ef4444' }} />
                Échoué
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full" style={{ border: '1.5px solid #3b82f6' }} />
                Planifié
              </div>
            </div>

            {/* Détail du jour */}
            {selectedDay && (
              <div className="card space-y-3">
                <h3 className="text-white font-medium">
                  Backups du {selectedDay}
                  <span className="text-gray-500 font-normal ml-2">({selectedEntries.length} entrée{selectedEntries.length > 1 ? 's' : ''})</span>
                </h3>

                {selectedEntries.length === 0 ? (
                  <p className="text-sm text-gray-500">Aucun backup ce jour</p>
                ) : (
                  <div className="space-y-2">
                    {selectedEntries.map((entry, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between rounded-lg px-3 py-2 text-sm"
                        style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
                      >
                        <div className="flex items-center gap-3">
                          <span
                            className="w-2 h-2 rounded-full flex-shrink-0"
                            style={{
                              backgroundColor:
                                entry.status === 'success' ? '#10b981' :
                                entry.status === 'error'   ? '#ef4444' : undefined,
                              border: entry.status === 'planned' ? '1.5px solid #3b82f6' : undefined,
                            }}
                          />
                          <span className="text-white">{entry.vm_name}</span>
                          {entry.policy_name && (
                            <span className="text-xs text-gray-500">{entry.policy_name}</span>
                          )}
                        </div>
                        <div className="flex items-center gap-3 text-xs text-gray-500">
                          {entry.size_bytes ? fmtBytes(entry.size_bytes) : ''}
                          <span className={`px-1.5 py-0.5 rounded ${
                            entry.status === 'success' ? 'bg-emerald-900/40 text-emerald-400' :
                            entry.status === 'error'   ? 'bg-red-900/40 text-red-400' :
                            'bg-blue-900/40 text-blue-400'
                          }`}>
                            {entry.status === 'planned' ? 'planifié' : entry.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
