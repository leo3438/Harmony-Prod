import { AlertTriangle, CheckCircle, HelpCircle, Loader2, XCircle } from 'lucide-react'
import type { Task } from '../../hooks/useTask'

/** Outcome of a Proxmox task. `name` reads like « La restauration ». */
export function TaskProgress({ task, name }: { task: Task; name: string }) {
  const [icon, title, detail] = (() => {
    switch (task.phase) {
      case 'idle':
        return [null, '', '']
      case 'starting':
        return [<Loader2 size={44} className="animate-spin text-harmony-400" />, `${name} : lancement…`, '']
      case 'running':
        return [<Loader2 size={44} className="animate-spin text-harmony-400" />, `${name} est en cours…`,
          'Vous pouvez quitter cette page : elle continue dans Proxmox, et reste visible dans les tâches.']
      case 'done':
        return task.warnings
          ? [<AlertTriangle size={44} className="text-yellow-400" />, `${name} est terminée, avec des avertissements`, 'Consultez le journal de la tâche.']
          : [<CheckCircle size={44} className="text-emerald-400" />, `${name} est terminée`, '']
      case 'failed':
        return [<XCircle size={44} className="text-red-400" />, `${name} a échoué`, task.message]
      case 'unknown':
        return [<HelpCircle size={44} className="text-yellow-400" />, `${name} : résultat inconnu`,
          `${task.message}. Vérifiez dans Proxmox avant de recommencer.`]
    }
  })()
  if (!icon) return null
  return (
    <div className="flex flex-col items-center gap-3 py-10 text-center" role="status">
      {icon}
      <h2 className="text-lg font-bold text-white">{title}</h2>
      {detail && <p className="text-sm text-gray-400 max-w-xl break-words">{detail}</p>}
    </div>
  )
}
