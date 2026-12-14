import { errorMessage } from '../api/errors'
import { LoadError } from '../components/ui/LoadError'
import { useLocation } from 'react-router-dom'
import { Header } from '../components/layout/Header'
import { MigrationWizard } from '../components/migration/MigrationWizard'
import { listJobs } from '../api/migration'
import { useEffect, useState } from 'react'
import type { MigrationJob, Vm } from '../api/types'
import clsx from 'clsx'

export default function Migration() {
  const location = useLocation()
  const initialVm = location.state?.vm as Vm | undefined
  const [jobs, setJobs] = useState<MigrationJob[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const load = () => listJobs()
      .then(j => { setJobs(j); setError(null) })
      .catch(e => setError(errorMessage(e)))
    load()
    const iv = setInterval(load, 5000)
    return () => clearInterval(iv)
  }, [])

  const STATUS_COLOR: Record<string, string> = {
    pending: 'text-yellow-400',
    running: 'text-harmony-400',
    success: 'text-emerald-400',
    error:   'text-red-400',
  }

  return (
    <div className="flex flex-col h-full">
      <Header title="Migration inter-serveur" />

      <div className="flex-1 overflow-auto">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 p-6">
          {/* Wizard */}
          <div className="lg:col-span-2">
            <MigrationWizard initialVm={initialVm} />
          </div>

          {/* Historique des jobs */}
          <div>
            <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
              Historique des migrations
            </h2>
            <div className="space-y-2">
              <LoadError message={error} />
              {jobs.length === 0 ? !error && (
                <p className="text-sm text-gray-500 card">Aucune migration récente</p>
              ) : (
                jobs.map(j => (
                  <div key={j.job_id} className="card text-xs space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="font-mono text-gray-400">#{j.job_id}</span>
                      <span className={clsx('font-medium', STATUS_COLOR[j.status] ?? 'text-gray-400')}>
                        {j.status}
                      </span>
                    </div>
                    <p className="text-gray-300 text-xs">{j.message}</p>
                    <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--hov)' }}>
                      <div
                        className={clsx('h-full rounded-full',
                          j.status === 'error' ? 'bg-red-500' :
                          j.status === 'success' ? 'bg-emerald-500' :
                          'bg-harmony-500'
                        )}
                        style={{ width: `${j.progress}%` }}
                      />
                    </div>
                    <p className="text-gray-600">{new Date(j.created_at).toLocaleString('fr-FR')}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
