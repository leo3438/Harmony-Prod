import api from '../client'

export interface PveTask {
  upid:      string
  node:      string
  pid?:      number
  starttime: number        // unix timestamp
  endtime?:  number
  type:      string        // qmstart | qmstop | vzdump | qmmigrate | …
  id?:       string        // vmid ou storage id
  user:      string        // root@pam
  status?:   string        // "OK" | "ERROR: …" | "running" | ""
}

export interface TaskLogLine {
  n:    number             // numéro de ligne (1-based)
  t:    string             // texte de la ligne
}

export interface TaskStatus {
  upid:      string
  node:      string
  type:      string
  id?:       string
  user:      string
  starttime: number
  status:    string        // "running" | "stopped"
  exitstatus?: string      // "OK" | "ERROR: …"  (si stopped)
}

// ── Task type labels ──────────────────────────────────────────────────────────

export const TASK_TYPE_LABELS: Record<string, string> = {
  qmstart:        'Démarrage VM',
  qmstop:         'Arrêt VM',
  qmshutdown:     'Arrêt propre VM',
  qmreboot:       'Redémarrage VM',
  qmsuspend:      'Suspension VM',
  qmresume:       'Reprise VM',
  qmmigrate:      'Migration VM',
  qmclone:        'Clone VM',
  qmsnapshot:     'Snapshot VM',
  qmrollback:     'Rollback VM',
  vzdump:         'Backup',
  vzrestore:      'Restauration',
  vzstart:        'Démarrage LXC',
  vzstop:         'Arrêt LXC',
  vzmigrate:      'Migration LXC',
  vzclone:        'Clone LXC',
  vzsnapshot:     'Snapshot LXC',
  vzrollback:     'Rollback LXC',
  download:       'Téléchargement',
  aptupdate:      'Mise à jour apt',
  srvreload:      'Rechargement service',
}

export const listTasks = (
  clusterId: string,
  node: string,
  limit = 50,
  typefilter?: string
): Promise<PveTask[]> =>
  api.get<{ tasks: PveTask[] }>(
    `/clusters/${clusterId}/nodes/${node}/tasks`,
    { params: { limit, typefilter } }
  ).then(r => r.data.tasks ?? (Array.isArray(r.data) ? r.data : []))

export const getTaskStatus = (
  clusterId: string,
  node: string,
  upid: string
): Promise<TaskStatus> =>
  api.get<{ status: TaskStatus }>(
    `/clusters/${clusterId}/nodes/${node}/tasks/${encodeURIComponent(upid)}/status`
  ).then(r => r.data.status)

export const getTaskLog = (
  clusterId: string,
  node: string,
  upid: string,
  start = 0,
  limit = 500
): Promise<{ log: TaskLogLine[]; start: number }> =>
  api.get(
    `/clusters/${clusterId}/nodes/${node}/tasks/${encodeURIComponent(upid)}/log`,
    { params: { start, limit } }
  ).then(r => r.data)
