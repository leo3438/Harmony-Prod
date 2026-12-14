import { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, Loader2, RefreshCw } from '../ui/icon'
import clsx from 'clsx'
import { jobHistory, getJob } from '../../api/automation/postinstall'
import type { PostInstallJob } from '../../api/automation/postinstall'
import { errorMessage } from '../../api/errors'
import { useAppStore } from '../../store/appStore'
import { LoadError } from '../ui/LoadError'
import { Swap } from '../ui/Swap'

const STATUS: Record<string, [string, string]> = {
  success: ['réussi', 'text-emerald-300 bg-emerald-900/30'],
  error: ['échec', 'text-red-300 bg-red-900/30'],
  running: ['en cours', 'text-blue-300 bg-blue-900/30'],
  pending: ['en attente', 'text-blue-300 bg-blue-900/30'],
  unknown: ['inconnu', 'text-yellow-300 bg-yellow-900/30'],
}

const when = (iso?: string) => iso ? new Date(iso.endsWith('Z') || iso.includes('+') ? iso : iso + 'Z').toLocaleString('fr-FR') : ''

/** Latest post-install runs on every VM; a row opens on its output */
export function JobHistory() {
  const clusters = useAppStore(s => s.clusters)
  const [jobs, setJobs] = useState<PostInstallJob[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [detail, setDetail] = useState<PostInstallJob | null>(null)
  const [detailError, setDetailError] = useState<string | null>(null)

  const load = async () => {
    setLoading(true)
    try {
      setJobs(await jobHistory())
      setError(null)
    } catch (e) {
      setJobs(null)
      setError(errorMessage(e))
    } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [])

  const toggle = async (id: string) => {
    if (open === id) { setOpen(null); return }
    setOpen(id)
    setDetail(null)
    setDetailError(null)
    try {
      setDetail(await getJob(id))
    } catch (e) {
      setDetailError(errorMessage(e))
    }
  }

  const clusterName = (id: string) => clusters.find(c => c.id === id)?.name ?? id

  return (
    <section>
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Historique des lancements</h2>
        <button onClick={load} title="Actualiser l'historique" className="p-1 text-gray-500 hover:text-gray-300">
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>
      <LoadError message={error} />
      {jobs?.length === 0 && <p className="text-sm text-gray-500">Aucun script lancé pour l'instant.</p>}
      {jobs && jobs.length > 0 && (
        <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--line)' }}>
          {jobs.map(j => {
            const [label, color] = STATUS[j.status] ?? [j.status, 'text-gray-400 bg-gray-800/60']
            return (
              <div key={j.id} style={{ borderBottom: '1px solid var(--line)' }}>
                <button onClick={() => toggle(j.id)} className="w-full flex items-center gap-3 px-4 py-2 text-left text-xs hover:bg-white/5">
                  <Swap>{open === j.id ? <ChevronDown size={12} className="text-gray-500" /> : <ChevronRight size={12} className="text-gray-500" />}</Swap>
                  <span className="text-gray-400 w-36 flex-shrink-0">{when(j.started_at)}</span>
                  <span className="text-gray-200 flex-1 truncate">{j.script_name}</span>
                  <span className="text-gray-400">{clusterName(j.cluster_id)} · VM {j.vmid}</span>
                  <span className="text-gray-500 uppercase">{j.method}</span>
                  <span className={clsx('px-1.5 py-0.5 rounded-full text-[10px]', color)}>{label}</span>
                </button>
                {open === j.id && (
                  <div className="px-4 py-3 space-y-2" style={{ backgroundColor: 'var(--bg)' }}>
                    <LoadError message={detailError} />
                    {!detail && !detailError && <Loader2 size={14} className="animate-spin text-gray-500" />}
                    {detail?.error && <pre className="text-xs text-red-300 whitespace-pre-wrap break-all">{detail.error}</pre>}
                    {detail && (
                      <pre className="text-xs text-gray-300 font-mono whitespace-pre-wrap break-all max-h-80 overflow-auto">
                        {detail.output || '(aucune sortie)'}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
