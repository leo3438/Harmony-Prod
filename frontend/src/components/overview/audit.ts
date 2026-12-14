import type { AuditEntry } from '../../api/access/audit'

export interface Activity { action: string; target: string; result: string; tone: 'ok' | 'err' | 'mut' }

const VM_ACTIONS: Record<string, string> = {
  start: 'Démarrage', stop: 'Arrêt forcé', shutdown: 'Arrêt', reboot: 'Redémarrage', reset: 'Réinitialisation',
  suspend: 'Mise en pause', resume: 'Reprise',
}

const body = (e: AuditEntry): Record<string, unknown> => {
  try { return e.body_summary ? JSON.parse(e.body_summary) : {} } catch { return {} }
}
const named = (v: unknown) => (typeof v === 'string' && v && v !== '***' ? v : '')

/** Lignes du journal qui ne disent rien de l'infrastructure */
export const isNoise = (e: AuditEntry) => e.method === 'GET' || /^\/api\/(auth|oidc)\//.test(e.path) || /\/check$|\/preflight$|\/test$/.test(e.path)

/** Une ligne du journal d'audit, dite simplement : « Redémarrage », « machine 104 » */
export function describe(e: AuditEntry, machine: (cluster: string, vmid: string) => string): Activity {
  const b = body(e)
  const p = e.path.replace(/^\/api/, '')
  const result: Activity = e.status === 403 ? { action: '', target: '', result: 'Refusé', tone: 'err' }
    : e.status >= 400 ? { action: '', target: '', result: 'Échec', tone: 'err' }
    : { action: '', target: '', result: 'Réussi', tone: 'ok' }

  const vm = p.match(/^\/clusters\/([^/]+)\/vms\/(?:[^/]+\/)?(\d+)(\/.*)?$/)
  if (vm) {
    const [, cluster, vmid, rest = ''] = vm
    result.target = machine(cluster, vmid)
    const snap = named(b.snapname) || named(b.snap_name) || named(b.name) || decodeURIComponent(rest.split('/')[2] ?? '')
    if (rest === '/action' || rest === '/status') result.action = VM_ACTIONS[String(b.action)] ?? 'Action sur la machine'
    else if (/^\/snapshots?$/.test(rest) && e.method === 'POST') result.action = snap ? `Création du snapshot « ${snap} »` : 'Création d\'un snapshot'
    else if (/^\/snapshots\/[^/]+\/rollback$/.test(rest)) result.action = `Retour au snapshot « ${snap} »`
    else if (/^\/snapshots\/[^/]+$/.test(rest) && e.method === 'DELETE') result.action = `Suppression du snapshot « ${snap} »`
    else if (rest === '/backups') result.action = 'Sauvegarde'
    else if (rest === '/migrate') result.action = named(b.target_node) || named(b.target) ? `Migration vers ${named(b.target_node) || named(b.target)}` : 'Migration'
    else if (rest === '/clone') result.action = 'Clone'
    else if (rest === '/config') result.action = 'Modification de la configuration'
    else if (/^\/disks\/.+\/resize$/.test(rest)) result.action = 'Agrandissement du disque'
    else if (rest.startsWith('/firewall')) result.action = 'Modification du pare-feu'
    else if (rest === '/tags') result.action = 'Modification des tags'
    else if (rest.startsWith('/notes')) result.action = 'Modification de la note'
    else result.action = generic(e.method)
    return result
  }
  const cluster = p.match(/^\/clusters(?:\/([^/]+))?(\/.*)?$/)
  if (cluster && !cluster[2]) {
    result.action = e.method === 'POST' ? 'Ajout d\'un cluster' : e.method === 'DELETE' ? 'Retrait d\'un cluster' : 'Modification d\'un cluster'
    result.target = named(b.name) || (cluster[1] ? `cluster ${cluster[1]}` : '')
    return result
  }
  if (cluster?.[2] === '/provision') { result.action = 'Création d\'une machine'; result.target = named(b.name); return result }
  if (cluster?.[2] === '/vms/bulk-action') { result.action = `${VM_ACTIONS[String(b.action)] ?? 'Action'} de plusieurs machines`; return result }
  if (cluster?.[2] === '/vms/import-yaml') { result.action = 'Création de machines depuis un YAML'; return result }
  result.action = generic(e.method)
  result.target = p.split('/').filter(Boolean).slice(0, 3).join(' / ')
  return result
}

const generic = (method: string) => ({ POST: 'Ajout', PUT: 'Modification', PATCH: 'Modification', DELETE: 'Suppression' } as Record<string, string>)[method] ?? method
