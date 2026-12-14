import { CheckCircle, XCircle, Loader2, Clock } from '../ui/icon'
import type { MigrationJob } from '../../api/types'
import clsx from 'clsx'

interface Form {
  src_cluster: string
  dst_cluster: string
  vm_type: string
  vmid: number | null
  dst_node: string
  [key: string]: unknown
}

interface Props {
  job: MigrationJob
  form: Form
}

export function MigrationProgress({ job, form }: Props) {
  const isDone = job.status === 'success' || job.status === 'error'

  return (
    <div className="card space-y-5">
      <div className="flex items-center gap-3">
        {job.status === 'running' || job.status === 'pending'
          ? <Loader2 size={22} className="text-harmony-400 animate-spin" />
          : job.status === 'success'
          ? <CheckCircle size={22} className="text-emerald-400" />
          : <XCircle size={22} className="text-red-400" />
        }
        <div>
          <h2 className="font-semibold text-white">
            {job.status === 'pending' && 'Migration en attente…'}
            {job.status === 'running' && 'Migration en cours'}
            {job.status === 'success' && 'Migration terminée'}
            {job.status === 'error'   && 'Échec de la migration'}
          </h2>
          <p className="text-xs text-gray-500 font-mono">Job #{job.job_id}</p>
        </div>
      </div>

      {/* Route */}
      <div className="rounded-lg px-4 py-3 flex items-center gap-3 text-sm" style={{ backgroundColor: 'var(--hov)' }}>
        <span className="text-harmony-400 font-medium">{form.src_cluster}</span>
        <span className="text-gray-600">→</span>
        <span className="text-blue-400 font-medium">{form.dst_cluster}</span>
        <span className="ml-auto text-gray-500 font-mono">{form.vm_type}/{form.vmid}</span>
      </div>

      {/* Barre de progression */}
      <div>
        <div className="flex justify-between text-xs text-gray-400 mb-1.5">
          <span>{job.message}</span>
          <span>{job.progress}%</span>
        </div>
        <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--hov)' }}>
          <div
            className={clsx(
              'h-full rounded-full transition-all duration-500',
              job.status === 'error'   ? 'bg-red-500' :
              job.status === 'success' ? 'bg-emerald-500' :
                                         'bg-harmony-500'
            )}
            style={{ width: `${job.progress}%` }}
          />
        </div>
      </div>

      {job.dst_vmid && isDone && job.status === 'success' && (
        <div className="bg-emerald-900/20 border border-emerald-800 rounded-lg p-3 text-sm text-emerald-300">
          VM disponible sur <strong>{form.dst_node}</strong> avec VMID <strong>{job.dst_vmid}</strong>
        </div>
      )}

      {job.pve_task && (
        <p className="text-xs text-gray-500 font-mono">Tâche PVE: {job.pve_task}</p>
      )}

      {job.completed_at && (
        <div className="flex items-center gap-1.5 text-xs text-gray-500">
          <Clock size={12} />
          Terminé le {new Date(job.completed_at).toLocaleString('fr-FR')}
        </div>
      )}
    </div>
  )
}
