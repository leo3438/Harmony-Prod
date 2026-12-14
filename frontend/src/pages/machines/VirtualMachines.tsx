import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Header } from '../../components/layout/Header'
import { SearchIcon } from '../../components/layout/icons'
import { useAppStore } from '../../store/appStore'
import { useAuthStore } from '../../store/authStore'
import { canChange, canOpen } from '../../store/roles'
import { getClusterVms } from '../../api/clusters'
import { bulkAction } from '../../api/machines/bulkOps'
import type { BulkActionPayload } from '../../api/machines/bulkOps'
import { errorMessage } from '../../api/errors'
import type { Vm } from '../../api/types'
import { norm } from '../../navigation/pages'
import { Segmented } from '../../components/ui/Segmented'

type StateFilter = 'all' | 'running' | 'stopped' | 'paused' | 'unknown'
type GroupAction = BulkActionPayload['action']

const PAGE = 50
const GB = 1024 ** 3

const STATE: Record<string, { label: string; color: string; filter: StateFilter }> = {
  running: { label: 'En marche', color: 'var(--ok)', filter: 'running' },
  stopped: { label: 'Arrêtée', color: 'var(--mut)', filter: 'stopped' },
  paused: { label: 'En pause', color: 'var(--warn)', filter: 'paused' },
  suspended: { label: 'En pause', color: 'var(--warn)', filter: 'paused' },
}
const stateOf = (v: Vm) => STATE[v.status] ?? { label: 'Inconnue', color: 'var(--warn)', filter: 'unknown' as const }

const kind = (v: Vm) => (v.type === 'lxc' ? 'conteneur' : 'VM')
const pct = (n: number) => `${Math.round(n)} %`
const gb = (bytes: number) => (bytes / GB).toLocaleString('fr-FR', { maximumFractionDigits: 1 })
const key = (v: Vm) => `${v.cluster_id}/${v.vmid}`

/** « 12 jours », « 3 heures », « 25 min » */
export function upFor(seconds: number) {
  if (!seconds) return ''
  const d = Math.floor(seconds / 86400)
  if (d >= 1) return `${d} ${d > 1 ? 'jours' : 'jour'}`
  const h = Math.floor(seconds / 3600)
  if (h >= 1) return `${h} ${h > 1 ? 'heures' : 'heure'}`
  return `${Math.max(1, Math.floor(seconds / 60))} min`
}

const GROUP: Record<GroupAction, { button: string; ask?: string; done: string }> = {
  start: { button: 'Démarrer', done: 'Démarrage lancé' },
  reboot: { button: 'Redémarrer', ask: 'Redémarrer', done: 'Redémarrage lancé' },
  shutdown: { button: 'Arrêter', ask: 'Arrêter', done: 'Arrêt lancé' },
  stop: { button: 'Forcer l\'arrêt', ask: 'Forcer l\'arrêt de', done: 'Arrêt forcé lancé' },
  snapshot: { button: 'Créer un snapshot', done: 'Snapshot lancé' },
}

const snapName = (d = new Date()) =>
  `groupe-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`

export default function VirtualMachines() {
  const { clusters, selectedCluster, setSelectedCluster } = useAppStore()
  const user = useAuthStore(s => s.user)
  const acts = canChange(user)

  const [vms, setVms] = useState<Vm[]>([])
  const [unread, setUnread] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [state, setState] = useState<StateFilter>('all')
  const [shown, setShown] = useState(PAGE)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [asking, setAsking] = useState<GroupAction | null>(null)
  const [running, setRunning] = useState(false)
  const [outcome, setOutcome] = useState<{ ok: string; failed: string[] } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const missed: string[] = []
    const lists = await Promise.all(clusters.filter(c => c.status === 'connected').map(c =>
      getClusterVms(c.id).then(l => l.map(v => ({ ...v, cluster_id: c.id })))
        .catch(e => { missed.push(`${c.name} : ${errorMessage(e)}`); return [] as Vm[] })))
    setVms(lists.flat().filter(v => !v.template))
    setUnread(missed)
    setLoading(false)
  }, [clusters])

  useEffect(() => { load() }, [load])

  const down = clusters.filter(c => c.status !== 'connected' && (!selectedCluster || c.id === selectedCluster))
  const several = clusters.length > 1
  // Le nom du cluster à côté du nœud, seulement quand les machines viennent de plusieurs clusters
  const mixed = new Set(vms.map(v => v.cluster_id)).size > 1
  const clusterName = (id: string) => clusters.find(c => c.id === id)?.name ?? id

  const inCluster = useMemo(() => vms.filter(v => !selectedCluster || v.cluster_id === selectedCluster), [vms, selectedCluster])
  const counts = useMemo(() => {
    const c: Record<StateFilter, number> = { all: inCluster.length, running: 0, stopped: 0, paused: 0, unknown: 0 }
    inCluster.forEach(v => { c[stateOf(v).filter]++ })
    return c
  }, [inCluster])

  const filtered = useMemo(() => {
    const q = norm(query.trim())
    return inCluster
      .filter(v => state === 'all' || stateOf(v).filter === state)
      .filter(v => !q || norm(`${v.name} ${v.vmid} ${v.tags ?? ''} ${v.node}`).includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
  }, [inCluster, state, query])

  const page = filtered.slice(0, shown)
  const pickedVms = vms.filter(v => picked.has(key(v)))
  const allPicked = page.length > 0 && page.every(v => picked.has(key(v)))
  const toggle = (v: Vm) => setPicked(p => { const n = new Set(p); n.has(key(v)) ? n.delete(key(v)) : n.add(key(v)); return n })
  const toggleAll = () => setPicked(allPicked ? new Set() : new Set(page.map(key)))
  const clear = () => { setPicked(new Set()); setAsking(null) }

  const run = async (action: GroupAction) => {
    setAsking(null)
    setRunning(true)
    const byCluster = new Map<string, Vm[]>()
    pickedVms.forEach(v => byCluster.set(v.cluster_id, [...(byCluster.get(v.cluster_id) ?? []), v]))
    const failed: string[] = []
    let ok = 0
    const name = snapName()
    await Promise.all([...byCluster].map(async ([cid, list]) => {
      try {
        const { results } = await bulkAction(cid, {
          action, snap_name: action === 'snapshot' ? name : undefined,
          vms: list.map(v => ({ vmid: v.vmid, node: v.node, type: v.type as 'qemu' | 'lxc' })),
        })
        results.forEach(r => {
          if (r.ok) ok++
          else failed.push(`${list.find(v => v.vmid === r.vmid)?.name ?? r.vmid} : ${r.error ?? 'refusé'}`)
        })
      } catch (e) {
        list.forEach(v => failed.push(`${v.name} : ${errorMessage(e)}`))
      }
    }))
    setRunning(false)
    setPicked(new Set())
    setOutcome({
      ok: ok ? `${GROUP[action].done} pour ${ok} ${ok > 1 ? 'machines' : 'machine'}${action === 'snapshot' ? ` (« ${name} »)` : ''}.` : '',
      failed,
    })
    setTimeout(load, 3000)
  }

  const n = pickedVms.length
  const selection = `${n} ${n > 1 ? 'machines sélectionnées' : 'machine sélectionnée'}`

  return (
    <div className="flex flex-col h-full">
      <Header title="Machines" clusterPicker={false}
        subtitle={<><span className="hidden md:inline">{inCluster.length} au total, VM et conteneurs</span><span className="md:hidden" style={{ fontSize: 17 }}>{inCluster.length}</span></>}
        actions={canOpen(user, '/create-vm') && (
          <Link className="btn bp" to="/create-vm"><span className="md:hidden">Créer</span><span className="hidden md:inline">Créer une machine</span></Link>
        )} />

      <div className="px-4 md:px-6 pt-4 pb-16 flex flex-col" style={{ gap: 20 }}>
        {unread.length > 0 && <p role="alert" style={{ margin: 0, fontSize: 14, color: 'var(--warn)' }}>Non lu : {unread.join(' ; ')}</p>}
        {down.map(c => (
          <p key={c.id} style={{ margin: 0, fontSize: 14, color: 'var(--warn)' }}>
            Les machines du cluster {c.name} ne sont pas listées : le cluster ne répond pas.
          </p>
        ))}

        {/* Filtres, ou barre d'actions quand des lignes sont cochées */}
        <div style={{ minHeight: 52 }} className="flex flex-col justify-center">
          {n === 0 && !running ? (
            <div className="flex flex-wrap items-center" style={{ gap: 12 }}>
              <label className="flex items-center" style={{ flex: '1 1 280px', gap: 8, height: 36, padding: '0 10px', border: '1px solid var(--ctl)', borderRadius: 4, background: 'var(--surf)', color: 'var(--mut)' }}>
                <SearchIcon />
                <span className="sr-only">Filtrer</span>
                <input type="text" value={query} placeholder="Filtrer par nom, ID ou tag"
                  onChange={e => { setQuery(e.target.value); setShown(PAGE) }}
                  style={{ flexGrow: 1, minWidth: 0, border: 0, outline: 0, font: "14px 'IBM Plex Sans', sans-serif", color: 'var(--ink)', background: 'transparent' }} />
              </label>
              <StateButtons counts={counts} state={state} onPick={s => { setState(s); setShown(PAGE) }} />
              {several && (
                <label className="hidden md:flex items-center" style={{ gap: 8, fontSize: 14, color: 'var(--mut)' }}>
                  Cluster
                  <select className="field" style={{ padding: '0 8px' }} value={selectedCluster ?? ''}
                    onChange={e => { setSelectedCluster(e.target.value || null); setPicked(new Set()) }}>
                    <option value="">Tous</option>
                    {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </label>
              )}
            </div>
          ) : (
            <div className="in flex flex-wrap items-center" style={{ gap: '8px 12px', padding: '8px 8px 8px 16px', borderRadius: 4, background: 'var(--acc)', color: 'var(--onAcc)' }}>
              {running ? (
                <span style={{ fontSize: 14, fontWeight: 500, flexGrow: 1 }} className="flex items-center gap-2"><span className="spin" aria-hidden="true" />Envoi en cours</span>
              ) : asking ? (
                <>
                  <span style={{ fontSize: 14, fontWeight: 500, flexGrow: 1 }}>{GROUP[asking].ask} {selection.replace(' sélectionnées', '').replace(' sélectionnée', '')} ?</span>
                  <button type="button" className="btn bw" style={{ background: 'var(--onAcc)', color: 'var(--acc)' }} onClick={() => run(asking)}>{GROUP[asking].button}</button>
                  <button type="button" className="btn bw" style={{ borderColor: 'transparent' }} onClick={() => setAsking(null)}>Annuler</button>
                </>
              ) : (
                <>
                  <span style={{ fontSize: 14, fontWeight: 500, flexGrow: 1 }}>{selection}</span>
                  {(['start', 'reboot', 'shutdown', 'snapshot'] as GroupAction[]).map(a => (
                    <button key={a} type="button" className="btn bw" onClick={() => GROUP[a].ask ? setAsking(a) : run(a)}>{GROUP[a].button}</button>
                  ))}
                  <button type="button" className="btn bw" style={{ borderColor: 'transparent' }} onClick={clear}>Annuler</button>
                </>
              )}
            </div>
          )}
        </div>

        {outcome && (
          <div role="status" className="in flex flex-col" style={{ gap: 4, fontSize: 14 }}>
            {outcome.ok && <span style={{ color: 'var(--ok)' }}>{outcome.ok} L'état se met à jour dans quelques secondes.</span>}
            {outcome.failed.map(f => <span key={f} style={{ color: 'var(--err)' }}>Non fait pour {f}</span>)}
          </div>
        )}

        {loading && vms.length === 0 ? (
          <p style={{ margin: 0, fontSize: 14, color: 'var(--mut)' }}><span className="spin" aria-hidden="true" /> Lecture des machines…</p>
        ) : filtered.length === 0 ? (
          <p style={{ margin: 0, fontSize: 14, color: 'var(--mut)' }}>
            {inCluster.length === 0 ? 'Aucune machine pour l\'instant.' : 'Aucune machine ne correspond à ces filtres.'}
          </p>
        ) : (
          <>
            <div className="hidden md:block" style={{ overflowX: 'auto' }}>
              <table className="t hover" style={{ minWidth: 900 }}>
                <thead><tr>
                  {acts && <th scope="col" style={{ width: '4%', paddingLeft: 8 }}>
                    <input type="checkbox" aria-label="Tout sélectionner" checked={allPicked} onChange={toggleAll} />
                  </th>}
                  <th scope="col" style={{ width: '20%' }}>Nom</th><th scope="col" style={{ width: '7%' }}>ID</th>
                  <th scope="col" style={{ width: '13%' }}>État</th><th scope="col" style={{ width: '14%' }}>Nœud</th>
                  <th scope="col" style={{ width: '10%' }}>Processeur</th><th scope="col" style={{ width: '13%' }}>Mémoire</th>
                  <th scope="col" style={{ width: '9%' }}>Disque</th><th scope="col" style={{ width: '10%' }}>Allumée depuis</th>
                </tr></thead>
                <tbody>
                  {page.map(v => <Row key={key(v)} vm={v} acts={acts} picked={picked.has(key(v))} onPick={() => toggle(v)}
                    cluster={mixed && !selectedCluster ? clusterName(v.cluster_id) : ''} />)}
                </tbody>
              </table>
            </div>

            <div className="md:hidden" style={{ borderTop: '1px solid var(--line)', background: 'var(--surf)', margin: '0 -16px' }}>
              {page.map(v => <MobileRow key={key(v)} vm={v} />)}
            </div>

            <div className="flex justify-between items-center" style={{ fontSize: 14, color: 'var(--mut)' }}>
              <span>{page.length} sur {filtered.length}</span>
              {filtered.length > shown && (
                <button type="button" onClick={() => setShown(s => s + PAGE)}
                  style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', color: 'var(--acc)', font: 'inherit' }}>
                  Afficher les {Math.min(PAGE, filtered.length - shown)} suivantes
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function StateButtons({ counts, state, onPick }: { counts: Record<StateFilter, number>; state: StateFilter; onPick: (s: StateFilter) => void }) {
  const options: [StateFilter, string][] = [['all', 'Toutes'], ['running', 'En marche'], ['stopped', 'Arrêtées'], ['paused', 'En pause'], ['unknown', 'Inconnues']]
  const shown = options.filter(([s]) => s === 'all' || s === 'running' || s === 'stopped' || counts[s] > 0)
  const opts = shown.map(([s, label]) => ({ value: s, label: `${label} ${counts[s]}` }))
  return (
    <>
      <Segmented label="État" className="hidden md:inline-flex" options={opts} value={state} onChange={onPick} />
      <div className="md:hidden" style={{ overflowX: 'auto', margin: '0 -16px', padding: '0 16px', width: 'calc(100% + 32px)' }}>
        <Segmented label="État" chips options={opts} value={state} onChange={onPick} />
      </div>
    </>
  )
}

const detail = (v: Vm) => `/vms/${v.cluster_id}/${v.type}/${v.vmid}?node=${v.node}`

function Row({ vm: v, acts, picked, onPick, cluster }: { vm: Vm; acts: boolean; picked: boolean; onPick: () => void; cluster: string }) {
  const s = stateOf(v)
  const on = v.status === 'running'
  const memRatio = v.maxmem ? v.mem / v.maxmem : 0
  const diskRatio = v.maxdisk && v.disk ? v.disk / v.maxdisk : null
  return (
    <tr>
      {acts && <td style={{ paddingLeft: 8 }}><input type="checkbox" aria-label={`Sélectionner ${v.name}`} checked={picked} onChange={onPick} /></td>}
      <th scope="row" style={{ fontWeight: 500 }}>
        <Link to={detail(v)}>{v.name || v.vmid}</Link>{' '}
        <span style={{ fontWeight: 400, fontSize: 13, color: 'var(--mut)' }}>{kind(v)}</span>
      </th>
      <td className="mono">{v.vmid}</td>
      <td style={{ color: s.color }}>{s.label}</td>
      <td style={{ whiteSpace: 'nowrap' }}>{v.node}{cluster && <span style={{ fontSize: 13, color: 'var(--mut)' }}>, {cluster}</span>}</td>
      <td>{on ? pct(v.cpu * 100) : ''}</td>
      <td style={on && memRatio >= 0.9 ? { color: 'var(--warn)', fontWeight: 600 } : on ? undefined : { color: 'var(--mut)' }}>
        {v.maxmem ? `${gb(on ? v.mem : 0)} / ${gb(v.maxmem)} Go` : ''}
      </td>
      <td style={diskRatio !== null && diskRatio >= 0.9 ? { color: 'var(--err)', fontWeight: 600 } : undefined}>
        {diskRatio !== null ? pct(diskRatio * 100) : ''}
      </td>
      <td>{on ? upFor(v.uptime) : ''}</td>
    </tr>
  )
}

function MobileRow({ vm: v }: { vm: Vm }) {
  const s = stateOf(v)
  const on = v.status === 'running'
  const memRatio = v.maxmem ? v.mem / v.maxmem : 0
  const diskRatio = v.maxdisk && v.disk ? v.disk / v.maxdisk : 0
  // À droite : le problème s'il y en a un, sinon l'état
  const top = on && diskRatio >= 0.9 ? { text: `Disque ${pct(diskRatio * 100)}`, color: 'var(--err)', bold: true }
    : on && memRatio >= 0.9 ? { text: `Mémoire ${pct(memRatio * 100)}`, color: 'var(--warn)', bold: true }
    : { text: s.label, color: s.color, bold: false }
  return (
    <Link className="li" to={detail(v)}>
      <div style={{ flexGrow: 1, minWidth: 0 }}>
        <div style={{ fontSize: 15, fontWeight: 500 }}>{v.name || v.vmid}</div>
        <div style={{ fontSize: 13, color: 'var(--mut)', marginTop: 2 }}>{v.type === 'lxc' ? 'Conteneur' : 'VM'} {v.vmid}, {v.node}</div>
      </div>
      <div style={{ textAlign: 'right' }}>
        <div style={{ fontSize: 13, color: top.color, fontWeight: top.bold ? 600 : 400 }}>{top.text}</div>
        {on && <div style={{ fontSize: 13, color: 'var(--mut)', marginTop: 2 }}>Processeur {pct(v.cpu * 100)}</div>}
      </div>
    </Link>
  )
}
