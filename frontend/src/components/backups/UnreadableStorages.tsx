import { AlertTriangle } from 'lucide-react'

/** Storages that could not be read: their backups are missing from the list */
export function UnreadableStorages({ errors }: { errors: string[] }) {
  if (errors.length === 0) return null
  return (
    <div role="alert" className="flex items-start gap-2 rounded-xl px-4 py-3 text-sm text-yellow-200 bg-yellow-900/20 border border-yellow-500/30">
      <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
      <div className="min-w-0 break-words">
        <p>Liste incomplète : {errors.length === 1 ? 'un stockage n\'a' : `${errors.length} stockages n'ont`} pas pu être lu{errors.length === 1 ? '' : 's'}.</p>
        <ul className="mt-1 text-xs text-yellow-300/80">
          {errors.map(e => <li key={e}>{e}</li>)}
        </ul>
      </div>
    </div>
  )
}
