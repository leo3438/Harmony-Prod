import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Header } from '../../components/layout/Header'
import { useClusters } from '../../hooks/useClusters'
import { useAppStore } from '../../store/appStore'
import { useAuthStore } from '../../store/authStore'
import { canOpen } from '../../store/roles'
import { getClusterNodes, getClusterVms, pingCluster } from '../../api/clusters'
import { listStorages } from '../../api/backups/storage'
import type { StoragePool } from '../../api/backups/storage'
import { listTasks } from '../../api/machines/tasks'
import type { PveTask } from '../../api/machines/tasks'
import { listEvents } from '../../api/monitoring/alerts'
import type { AlertEvent } from '../../api/monitoring/alerts'
import { listAuditLog } from '../../api/access/audit'
import { listSslCerts } from '../../api/nodes/sysadmin'
import type { SslCert } from '../../api/nodes/sysadmin'
import type { AuditEntry } from '../../api/access/audit'
import { errorMessage } from '../../api/errors'
import type { Cluster, PveNode, Vm } from '../../api/types'
import { capitalize, clock, count, parseUtc, since } from '../../components/overview/words'
import { describe, isNoise } from '../../components/overview/audit'

/** What one cluster told us; `error` when a part could not be read */
interface ClusterData {
  nodes: PveNode[]
  vms: Vm[]
  storages: StoragePool[]
  failedBackups: (PveTask & { node: string })[]
  errors: string[]
}

const REFRESH_MS = 30000
const DAY = 86400

/** Used share of the storages; a shared storage counts once */
function storageUse(storages: StoragePool[]) {
  const seen = new Set<string>()
  let used = 0, total = 0
  for (const s of storages) {
    if (!s.total || s.active === 0 || s.enabled === 0) continue
    const key = s._shared ? s.storage : `${s._node}/${s.storage}`
    if (seen.has(key)) continue
    seen.add(key)
    used += s.used ?? 0
    total += s.total
  }
  return total ? used / total : null
}

const share = (nodes: PveNode[], used: (n: PveNode) => number, max: (n: PveNode) => number) => {
  const online = nodes.filter(n => n.status === 'online')
  const total = online.reduce((s, n) => s + max(n), 0)
  return total ? online.reduce((s, n) => s + used(n), 0) / total : null
}

async function readCluster(c: Cluster): Promise<ClusterData> {
  const errors: string[] = []
  const note = (what: string) => (e: unknown) => { errors.push(`${what} : ${errorMessage(e)}`); return null }
  const [nodes, vms, storages] = await Promise.all([
    getClusterNodes(c.id).catch(note('nœuds')),
    getClusterVms(c.id).catch(note('machines')),
    listStorages(c.id).then(r => r.storages).catch(note('stockage')),
  ])
  const since = Date.now() / 1000 - DAY
  const tasks = await Promise.all((nodes ?? []).filter(n => n.status === 'online').map(n =>
    listTasks(c.id, n.node, 30, 'vzdump').then(l => l.map(t => ({ ...t, node: n.node }))).catch(note(`tâches de ${n.node}`))))
  const failedBackups = tasks.flat().filter((t): t is PveTask & { node: string } =>
    !!t && t.starttime > since && !!t.status && t.status !== 'OK' && t.status !== 'running' && !t.status.startsWith('WARNINGS'))
  return { nodes: nodes ?? [], vms: vms ?? [], storages: storages ?? [], failedBackups, errors }
}

export default function Dashboard() {
  const { clusters: all, reload } = useClusters()
  const selected = useAppStore(s => s.selectedCluster)
  const user = useAuthStore(s => s.user)
  const clusters = useMemo(() => all.filter(c => !selected || c.id === selected), [all, selected])

  const [data, setData] = useState<Record<string, ClusterData>>({})
  const [alerts, setAlerts] = useState<AlertEvent[]>([])
  const [alertsError, setAlertsError] = useState<string | null>(null)
  const [audit, setAudit] = useState<AuditEntry[] | null>(null)
  const [certs, setCerts] = useState<SslCert[]>([])
  const [readAt, setReadAt] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now())
  const showActivity = canOpen(user, '/audit')

  const load = useCallback(async () => {
    const results = await Promise.all(all.filter(c => c.status === 'connected').map(async c => [c.id, await readCluster(c)] as const))
    setData(Object.fromEntries(results))
    await listEvents('active').then(l => { setAlerts(l); setAlertsError(null) }).catch(e => setAlertsError(`alertes : ${errorMessage(e)}`))
    await listSslCerts().then(setCerts).catch(e => setAlertsError(prev => [prev, `certificats : ${errorMessage(e)}`].filter(Boolean).join(' ; ')))
    if (showActivity) await listAuditLog(60).then(setAudit).catch(() => setAudit(null))
    setReadAt(Date.now())
  }, [all, showActivity])

  useEffect(() => {
    load()
    const t = setInterval(load, REFRESH_MS)
    return () => clearInterval(t)
  }, [load])
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  const down = clusters.filter(c => c.status !== 'connected')
  const shown = clusters.map(c => data[c.id]).filter(Boolean)
  const vms = shown.flatMap(d => d.vms.filter(v => !v.template))
  const running = vms.filter(v => v.status === 'running').length
  const nodeCount = shown.reduce((s, d) => s + d.nodes.length, 0)
  const machineName = (cluster: string, vmid: string) => {
    const vm = data[cluster]?.vms.find(v => String(v.vmid) === vmid)
    return vm?.name ? `${vm.name} (${vmid})` : `machine ${vmid}`
  }

  return (
    <div className="flex flex-col h-full">
      <Header title="Vue d'ensemble"
        note={readAt && `Actualisé il y a ${Math.max(0, Math.round((now - readAt) / 1000))} s`}
        actions={clusters.length > 0 && canOpen(user, '/create-vm') && <Link className="btn bp hidden md:inline-flex" to="/create-vm">Créer une machine</Link>} />

      <div className="px-4 md:px-6 pt-4 pb-16 md:px-6 md:pt-6 flex flex-col" style={{ gap: 40 }}>
        <Summary clusters={clusters} down={down} nodeCount={nodeCount} running={running} total={vms.length} />

        <ToHandle clusters={clusters} down={down} data={data} alerts={alerts.filter(a => !selected || a.cluster_id === selected)}
          alertsError={alertsError} certs={certs} machineName={machineName} onReconnected={reload} />

        {clusters.length > 0 && <ClusterTable clusters={clusters} data={data} />}

        {showActivity && audit && (
          <RecentActivity entries={audit.filter(e => !isNoise(e)).slice(0, 6)} machineName={machineName} />
        )}
      </div>
    </div>
  )
}

function Summary({ clusters, down, nodeCount, running, total }: {
  clusters: Cluster[]; down: Cluster[]; nodeCount: number; running: number; total: number
}) {
  if (clusters.length === 0) {
    return (
      <p style={{ margin: 0, fontSize: 17, lineHeight: 1.5, maxWidth: 780, color: 'var(--ink2)' }}>
        Aucun cluster pour l'instant. <Link to="/add-cluster">Ajouter un cluster</Link>
      </p>
    )
  }
  return (
    <p style={{ margin: 0, fontSize: 17, lineHeight: 1.5, maxWidth: 780, color: 'var(--ink2)' }}>
      {capitalize(count(clusters.length, 'cluster', 'clusters'))}, {count(nodeCount, 'nœud', 'nœuds')}.{' '}
      {total > 0 && <>{running} {running > 1 ? 'machines' : 'machine'} sur {total} {running > 1 ? 'sont' : 'est'} en marche.{' '}</>}
      {down.map((c, i) => (
        <span key={c.id}>{i > 0 && ' '}Le cluster <strong style={{ fontWeight: 600 }}>{c.name}</strong> ne répond pas.</span>
      ))}
    </p>
  )
}

/** Rows of « À traiter » */
interface Todo { key: string; tone: 'err' | 'warn'; label: string; text: React.ReactNode; when?: string; action: React.ReactNode }

const METRIC: Record<string, string> = { cpu: 'Processeur', mem: 'Mémoire', disk: 'Disque', swap: 'Swap' }

function ToHandle({ clusters, down, data, alerts, alertsError, certs, machineName, onReconnected }: {
  clusters: Cluster[]; down: Cluster[]; data: Record<string, ClusterData>; alerts: AlertEvent[]; alertsError: string | null; certs: SslCert[]
  machineName: (cluster: string, vmid: string) => string; onReconnected: () => void
}) {
  const several = clusters.length > 1
  const name = (id: string) => clusters.find(c => c.id === id)?.name ?? id
  const todos: Todo[] = [
    ...alerts.map(a => ({
      key: 'a' + a.id, tone: a.severity === 'critical' ? 'err' as const : 'warn' as const,
      label: a.metric === 'disk' && a.severity === 'critical' ? 'Disque plein' : METRIC[a.metric] ?? a.metric,
      text: <>{a.node}{several ? ` (${name(a.cluster_id)})` : ''} : {METRIC[a.metric]?.toLowerCase() ?? a.metric} à {Math.round(a.value)}&nbsp;%, au-dessus du seuil de {a.threshold}&nbsp;%.</>,
      when: since(parseUtc(a.fired_at)),
      action: <Link className="btn" to="/nodes">Voir le nœud</Link>,
    })),
    ...clusters.flatMap(c => (data[c.id]?.failedBackups ?? []).map(t => ({
      key: 'b' + t.upid, tone: 'err' as const, label: 'Sauvegarde',
      text: <>La sauvegarde {t.id ? `de ${machineName(c.id, t.id)}` : `du nœud ${t.node}`} a échoué : {t.status}.</>,
      when: clock(new Date(t.starttime * 1000)),
      action: <Link className="btn" to="/tasks">Voir les tâches</Link>,
    }))),
    ...certs.map(c => ({ c, days: Math.ceil((new Date(c.expires_at).getTime() - Date.now()) / 86400000) }))
      .filter(({ days }) => days < 30)
      .map(({ c, days }) => ({
        key: 's' + c.id, tone: days < 0 ? 'err' as const : 'warn' as const, label: 'Certificat',
        text: days < 0
          ? <>Le certificat de {c.domain} a expiré le {new Date(c.expires_at).toLocaleDateString('fr-FR')}.</>
          : <>Le certificat de {c.domain} expire {days === 0 ? "aujourd'hui" : `dans ${days} ${days > 1 ? 'jours' : 'jour'}`}.</>,
        action: <Link className="btn" to="/ssl-certs">Voir les certificats</Link>,
      })),
    ...down.map(c => ({
      key: 'c' + c.id, tone: 'warn' as const, label: 'Injoignable',
      text: <Unreachable cluster={c} />, action: <RetryConnection cluster={c} onReconnected={onReconnected} />,
    })),
  ].sort((a, b) => (a.tone === b.tone ? 0 : a.tone === 'err' ? -1 : 1))

  const unread = clusters.flatMap(c => (data[c.id]?.errors ?? []).map(e => `${c.name}, ${e}`))

  return (
    <section className="flex flex-col" style={{ gap: 12 }}>
      <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>
        À traiter <span style={{ fontWeight: 400, color: 'var(--mut)' }}>{todos.length}</span>
      </h2>
      {alertsError && <p role="alert" style={{ margin: 0, fontSize: 14, color: 'var(--warn)' }}>Non lu : {alertsError}</p>}
      {unread.length > 0 && <p role="alert" style={{ margin: 0, fontSize: 14, color: 'var(--warn)' }}>Non lu : {unread.join(' ; ')}</p>}
      {todos.length === 0 ? (
        <p style={{ margin: 0, fontSize: 14, color: 'var(--mut)' }}>Rien à traiter pour l'instant.</p>
      ) : (
        <div style={{ border: '1px solid var(--line)', borderRadius: 4, background: 'var(--surf)' }}>
          {todos.map((t, i) => (
            <div key={t.key} className="flex flex-wrap items-center"
              style={{ gap: '12px 20px', padding: '14px 16px', borderBottom: i < todos.length - 1 ? '1px solid var(--line2)' : 0 }}>
              <span style={{ width: 110, fontSize: 13, fontWeight: 600, color: `var(--${t.tone})` }}>{t.label}</span>
              <span style={{ flex: '1 1 360px', fontSize: 14, lineHeight: 1.45 }}>{t.text}</span>
              {t.when && <span style={{ fontSize: 13, color: 'var(--mut)', width: 110 }}>{t.when}</span>}
              {t.action}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function Unreachable({ cluster }: { cluster: Cluster }) {
  return <>Le cluster {cluster.name} ne répond pas à l'adresse {cluster.host}{cluster.status_msg ? ` : ${cluster.status_msg}` : ''}.</>
}

/** « Tester la connexion », puis « Réessayer » avec la raison si ça ne répond toujours pas */
function RetryConnection({ cluster, onReconnected }: { cluster: Cluster; onReconnected: () => void }) {
  const [state, setState] = useState<'idle' | 'run' | 'fail'>('idle')
  const [why, setWhy] = useState('')
  const test = async () => {
    setState('run')
    try {
      const r = await pingCluster(cluster.id)
      if (r.ok) { onReconnected(); return }
      setWhy(r.msg)
    } catch (e) {
      setWhy(errorMessage(e))
    }
    setState('fail')
  }
  if (state === 'run') return <button type="button" className="btn" disabled><span className="spin" aria-hidden="true" />Test en cours</button>
  return (
    <>
      {state === 'fail' && <span className="in" style={{ flexBasis: '100%', fontSize: 14, color: 'var(--warn)' }}>Toujours injoignable : {why}</span>}
      <button type="button" className="btn" onClick={test}>{state === 'fail' ? 'Réessayer' : 'Tester la connexion'}</button>
    </>
  )
}

/** Barre fine de la maquette ; orange à partir de 85 % */
function Bar({ value }: { value: number | null }) {
  if (value === null) return <span style={{ color: 'var(--mut)' }}>inconnu</span>
  const pct = Math.round(value * 100)
  const high = pct >= 85
  return (
    <div className="flex items-center" style={{ gap: 10 }}>
      <div style={{ width: 72, height: 4, borderRadius: 2, background: high ? 'var(--warnT)' : 'var(--track)' }}>
        <div style={{ width: `${Math.min(pct, 100)}%`, height: 4, borderRadius: 2, background: high ? 'var(--warn)' : 'var(--acc)' }} />
      </div>
      <span style={high ? { color: 'var(--warn)' } : undefined}>{pct}&nbsp;%</span>
    </div>
  )
}

function ClusterTable({ clusters, data }: { clusters: Cluster[]; data: Record<string, ClusterData> }) {
  const rows = clusters.map(c => {
    const d = data[c.id]
    const vms = d?.vms.filter(v => !v.template) ?? []
    return {
      c, d, up: c.status === 'connected',
      nodes: d ? d.nodes.length : c.node_count ?? null,
      running: vms.filter(v => v.status === 'running').length, total: vms.length,
      cpu: d ? share(d.nodes, n => n.cpu * n.maxcpu, n => n.maxcpu) : null,
      mem: d ? share(d.nodes, n => n.mem, n => n.maxmem) : null,
      disk: d ? storageUse(d.storages) : null,
    }
  })
  return (
    <section className="flex flex-col" style={{ gap: 12 }}>
      <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>Clusters</h2>

      <div className="hidden md:block" style={{ overflowX: 'auto' }}>
        <table className="t" style={{ minWidth: 760 }}>
          <thead><tr>
            <th scope="col" style={{ width: '22%' }}>Nom</th><th scope="col" style={{ width: '20%' }}>État</th>
            <th scope="col" style={{ width: '13%' }}>Machines</th><th scope="col" style={{ width: '15%' }}>Processeur</th>
            <th scope="col" style={{ width: '15%' }}>Mémoire</th><th scope="col" style={{ width: '15%' }}>Stockage</th>
          </tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.c.id}>
                <th scope="row" style={{ textAlign: 'left', fontWeight: 500 }}>
                  <Link to="/nodes">{r.c.name}</Link>
                  {r.nodes !== null && <div style={{ fontWeight: 400, fontSize: 13, color: 'var(--mut)', marginTop: 2 }}>{r.nodes} {r.nodes > 1 ? 'nœuds' : 'nœud'}</div>}
                </th>
                {r.up ? <>
                  <td><span style={{ color: 'var(--ok)' }}>Connecté</span></td>
                  <td>{r.d ? `${r.running} sur ${r.total}` : <span style={{ color: 'var(--mut)' }}>lecture…</span>}</td>
                  <td><Bar value={r.cpu} /></td><td><Bar value={r.mem} /></td><td><Bar value={r.disk} /></td>
                </> : <>
                  <td><span style={{ color: 'var(--warn)' }}>Injoignable</span></td>
                  <td style={{ color: 'var(--mut)' }}>état inconnu</td>
                  <td style={{ color: 'var(--mut)' }}>inconnu</td><td style={{ color: 'var(--mut)' }}>inconnu</td><td style={{ color: 'var(--mut)' }}>inconnu</td>
                </>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Téléphone : une ligne par cluster, comme la maquette mobile */}
      <div className="md:hidden" style={{ borderTop: '1px solid var(--line)', background: 'var(--surf)', margin: '0 -16px' }}>
        {rows.map(r => (
          <Link key={r.c.id} to="/nodes" className="flex items-center"
            style={{ gap: 12, minHeight: 60, padding: '8px 16px', borderBottom: '1px solid var(--line2)', color: 'var(--ink)', textDecoration: 'none' }}>
            <div style={{ flexGrow: 1 }}>
              <div style={{ fontSize: 15, fontWeight: 500 }}>{r.c.name}</div>
              <div style={{ fontSize: 13, color: 'var(--mut)', marginTop: 2 }}>
                {r.up
                  ? [r.cpu !== null && `Processeur ${Math.round(r.cpu * 100)} %`, r.mem !== null && `mémoire ${Math.round(r.mem * 100)} %`].filter(Boolean).join(', ') || 'lecture…'
                  : 'état inconnu'}
              </div>
            </div>
            <span style={{ fontSize: 13, color: r.up ? 'var(--ok)' : 'var(--warn)' }}>{r.up ? 'Connecté' : 'Injoignable'}</span>
          </Link>
        ))}
      </div>
    </section>
  )
}

function RecentActivity({ entries, machineName }: { entries: AuditEntry[]; machineName: (c: string, v: string) => string }) {
  return (
    <section className="hidden md:flex flex-col" style={{ gap: 12 }}>
      <div className="flex items-baseline" style={{ gap: 16 }}>
        <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600, flexGrow: 1 }}>Activité récente</h2>
        <Link to="/audit" style={{ fontSize: 14 }}>Tout l'historique</Link>
      </div>
      {entries.length === 0 ? (
        <p style={{ margin: 0, fontSize: 14, color: 'var(--mut)' }}>Aucune action pour l'instant.</p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="t" style={{ minWidth: 760 }}>
            <thead><tr>
              <th scope="col" style={{ width: '12%' }}>Heure</th><th scope="col" style={{ width: '34%' }}>Action</th>
              <th scope="col" style={{ width: '22%' }}>Cible</th><th scope="col" style={{ width: '14%' }}>Par</th>
              <th scope="col" style={{ width: '18%' }}>Résultat</th>
            </tr></thead>
            <tbody>
              {entries.map(e => {
                const a = describe(e, machineName)
                return (
                  <tr key={e.id}>
                    <td className="mono">{clock(parseUtc(e.ts))}</td>
                    <td>{a.action}</td>
                    <td>{a.target}</td>
                    <td>{e.username || <span style={{ color: 'var(--mut)' }}>inconnu</span>}</td>
                    <td style={{ color: `var(--${a.tone})` }}>{a.result}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
