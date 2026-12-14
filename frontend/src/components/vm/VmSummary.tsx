import { useEffect, useState } from 'react'
import type { Vm } from '../../api/types'
import { fetchVmRrd } from '../../api/machines/rrd'
import type { RrdPoint } from '../../api/machines/rrd'
import { listBackups } from '../../api/backups/backups'
import type { Backup } from '../../api/backups/backups'
import { listSnapshots } from '../../api/machines/snapshots'
import type { Snapshot } from '../../api/machines/snapshots'
import { vmAddresses } from '../../api/machines/addresses'
import { errorMessage } from '../../api/errors'
import { AreaChart, pctScale } from '../charts/AreaChart'
import { autostart, mac, mainDisk, note, staticIp } from './describe'
import type { VmConf } from './describe'

interface Props {
  vm: Vm
  config: VmConf | null
  clusterId: string
  /** Ouvre le panneau des sauvegardes (sauvegarder, restaurer) */
  onBackups: () => void
  onSnapshots: () => void
  onEdit?: () => void
}

const GB = 1024 ** 3
const fr = (n: number, digits = 1) => n.toLocaleString('fr-FR', { maximumFractionDigits: digits })
const pct = (n: number) => `${Math.round(n)} %`
const two = (n: number) => String(n).padStart(2, '0')

/** « 10/12 03:00 » */
export const shortDate = (t: number) => {
  const d = new Date(t * 1000)
  return `${two(d.getDate())}/${two(d.getMonth() + 1)} ${two(d.getHours())}:${two(d.getMinutes())}`
}
/** « Aujourd'hui, 03:00 », « Hier, 03:00 », « 08/12, 03:00 » */
export const dayDate = (t: number, now = new Date()) => {
  const d = new Date(t * 1000)
  const days = Math.round((new Date(now.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86400000)
  const hm = `${two(d.getHours())}:${two(d.getMinutes())}`
  return days === 0 ? `Aujourd'hui, ${hm}` : days === 1 ? `Hier, ${hm}` : `${two(d.getDate())}/${two(d.getMonth() + 1)}, ${hm}`
}
/** « avant-maj, créé aujourd'hui à 15:02 » */
export const snapshotLine = (s: Snapshot, now = new Date()) => {
  if (!s.snaptime) return s.name
  const when = dayDate(s.snaptime, now).replace("Aujourd'hui, ", "aujourd'hui à ").replace('Hier, ', 'hier à ').replace(', ', ' à ')
  return `${s.name}, créé ${/^\d/.test(when) ? `le ${when}` : when}`
}

const H2 = { margin: 0, fontSize: 16, fontWeight: 600 } as const
const LINK = { background: 'none', border: 0, padding: 0, cursor: 'pointer', color: 'var(--acc)', font: 'inherit', fontSize: 14 } as const
const Unread = ({ text }: { text: string }) => <p style={{ margin: 0, fontSize: 14, color: 'var(--warn)' }}>Non lu : {text}</p>

export function VmSummary({ vm, config, clusterId, onBackups, onSnapshots, onEdit }: Props) {
  const [rrd, setRrd] = useState<RrdPoint[] | null>(null)
  const [rrdError, setRrdError] = useState('')
  const [backups, setBackups] = useState<Backup[] | null>(null)
  const [backupError, setBackupError] = useState('')
  const [snaps, setSnaps] = useState<Snapshot[] | null>(null)
  const [ip, setIp] = useState<string | null>(null)
  const kind = vm.type as 'qemu' | 'lxc'

  useEffect(() => {
    let live = true
    fetchVmRrd(clusterId, kind, vm.vmid, vm.node, 'hour')
      .then(r => { if (live) { setRrd(r.filter(p => p.cpu !== undefined)); setRrdError('') } })
      .catch(e => { if (live) { setRrd([]); setRrdError(errorMessage(e)) } })
    listBackups(clusterId, kind, vm.vmid, vm.node)
      .then(r => { if (live) { setBackups([...r.backups].sort((a, b) => b.ctime - a.ctime)); setBackupError(r.errors.join(' ; ')) } })
      .catch(e => { if (live) { setBackups([]); setBackupError(errorMessage(e)) } })
    listSnapshots(clusterId, kind, vm.vmid, vm.node)
      .then(s => { if (live) setSnaps(s.filter(x => x.name !== 'current').sort((a, b) => (b.snaptime ?? 0) - (a.snaptime ?? 0))) })
      .catch(() => { if (live) setSnaps(null) })
    vmAddresses(clusterId, kind, vm.vmid, vm.node)
      .then(cards => { if (live) setIp(cards.map(c => c.ip).filter(Boolean).join(', ')) })
      .catch(() => { if (live) setIp(null) })
    return () => { live = false }
  }, [clusterId, kind, vm.vmid, vm.node])

  const on = vm.status === 'running'
  const cpuNow = vm.cpu * 100
  const memNow = `${fr(on ? vm.mem / GB : 0)} sur ${fr(vm.maxmem / GB)} Go`
  const diskUsed = vm.maxdisk && vm.disk ? vm.disk / vm.maxdisk * 100 : null
  const address = ip ?? staticIp(config)
  const cpuPoints = (rrd ?? []).map(p => ({ time: p.time, value: (p.cpu ?? 0) * 100 }))
  const memPoints = (rrd ?? []).map(p => ({ time: p.time, value: (p.mem ?? 0) / GB }))
  const cpuMax = pctScale(Math.max(1, ...cpuPoints.map(p => p.value)))
  const memMax = vm.maxmem / GB || 1
  const disk = mainDisk(config)
  const text = note(config)
  const tags = (vm.tags ?? '').split(/[;,]/).filter(Boolean)
  const lastBackups = (backups ?? []).slice(0, 3)

  const chart = (title: string, now: string, points: { time: number; value: number }[], max: number, label: (v: number) => string) => (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
        <h2 style={{ ...H2, flexGrow: 1 }}>{title}</h2>
        {on && <span style={{ fontSize: 14 }}>{now}</span>}
        <span style={{ fontSize: 13, color: 'var(--mut)' }}>sur la dernière heure</span>
      </div>
      {rrd === null ? <p style={{ margin: 0, fontSize: 14, color: 'var(--mut)' }}>Lecture en cours</p>
        : rrdError ? <Unread text={rrdError} />
        : points.length < 2 ? <p style={{ margin: 0, fontSize: 14, color: 'var(--mut)' }}>Pas encore de mesure sur cette période.</p>
        : <AreaChart points={points} max={max} label={label} ariaLabel={`${title} sur la dernière heure`} />}
    </section>
  )

  return (
    <>
      <div className="hidden md:flex flex-wrap" style={{ gap: 40 }}>
        <div style={{ flex: '2 1 520px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 32 }}>
          {chart('Processeur', `${pct(cpuNow)} maintenant`, cpuPoints, cpuMax, v => pct(v))}
          {chart('Mémoire', memNow, memPoints, memMax, v => `${fr(v)} Go`)}
          <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
              <h2 style={{ ...H2, flexGrow: 1 }}>Sauvegardes</h2>
              <button type="button" style={LINK} onClick={onBackups}>Sauvegarder maintenant</button>
            </div>
            {backupError && <Unread text={backupError} />}
            {backups === null ? <p style={{ margin: 0, fontSize: 14, color: 'var(--mut)' }}>Lecture en cours</p>
              : lastBackups.length === 0 ? (!backupError && <p style={{ margin: 0, fontSize: 14, color: 'var(--mut)' }}>Aucune sauvegarde de cette machine.</p>)
              : (
                <div style={{ borderTop: '1px solid var(--line)' }}>
                  {lastBackups.map((b, i) => (
                    <div key={b.volid} className="row" style={i === lastBackups.length - 1 ? { borderBottom: 0 } : undefined}>
                      <span className="mono" style={{ width: 120 }}>{shortDate(b.ctime)}</span>
                      <span style={{ flexGrow: 1 }}>{b._storage ?? b.volid.split(':')[0]}, {fr(b.size / GB)} Go</span>
                      <button type="button" style={LINK} onClick={onBackups}>Restaurer</button>
                    </div>
                  ))}
                </div>
              )}
          </section>
        </div>

        <aside style={{ flex: '1 1 260px', minWidth: 0 }}>
          <h2 style={{ ...H2, marginBottom: 14 }}>Informations</h2>
          <dl className="facts">
            <dt>Adresse IP</dt>
            <dd className={address ? 'mono' : undefined} style={address ? undefined : { color: 'var(--mut)' }}>
              {address || (vm.type === 'qemu' && on ? 'Inconnue, l\'agent invité ne répond pas' : 'Inconnue')}
            </dd>
            {mac(config) && <><dt>Adresse MAC</dt><dd className="mono">{mac(config)}</dd></>}
            {disk && <><dt>Disque</dt><dd>{disk}{diskUsed !== null ? `, ${pct(diskUsed)} utilisés` : ''}</dd></>}
            {config && <><dt>Démarrage automatique</dt><dd>{autostart(config)}</dd></>}
            {tags.length > 0 && <><dt>Tags</dt><dd>{tags.map(t => <span key={t} className="tag" style={{ marginRight: 4 }}>{t}</span>)}</dd></>}
            <dt>Snapshots</dt>
            <dd>
              {snaps === null ? <span style={{ color: 'var(--mut)' }}>Non lus</span>
                : snaps.length === 0 ? 'Aucun'
                : <>{snapshotLine(snaps[0])}{snaps.length > 1 && <span style={{ color: 'var(--mut)' }}>, et {snaps.length - 1} de plus</span>}</>}
              {' '}<button type="button" style={{ ...LINK, fontSize: 13 }} onClick={onSnapshots}>Gérer</button>
            </dd>
            {text && <><dt>Note</dt><dd style={{ lineHeight: 1.5, whiteSpace: 'pre-line' }}>{text}</dd></>}
          </dl>
          {onEdit && <button type="button" style={LINK} onClick={onEdit}>Modifier</button>}
        </aside>
      </div>

      <div className="md:hidden" style={{ margin: '0 -16px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)', background: 'var(--surf)' }}>
          <Stat label="Processeur" value={on ? pct(cpuNow) : ''} fallback="Arrêtée" right bottom />
          <Stat label="Mémoire" value={on ? `${fr(vm.mem / GB)} / ${fr(vm.maxmem / GB)} Go` : ''} fallback="Arrêtée" bottom />
          <Stat label="Disque" value={diskUsed !== null ? pct(diskUsed) : ''} fallback="Inconnu" right />
          <div style={{ padding: '14px 16px' }}>
            <div style={{ fontSize: 13, color: 'var(--mut)' }}>Adresse IP</div>
            <div className="mono" style={{ fontSize: 16, marginTop: 6, overflowWrap: 'anywhere' }}>{address || 'Inconnue'}</div>
          </div>
        </div>
        <div style={{ padding: '20px 16px 4px', display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <h2 style={{ ...H2, flexGrow: 1 }}>Processeur</h2>
          <span style={{ fontSize: 13, color: 'var(--mut)' }}>dernière heure</span>
        </div>
        <div style={{ padding: '0 16px' }}>
          {rrdError ? <Unread text={rrdError} />
            : cpuPoints.length > 1 && <AreaChart points={cpuPoints} max={cpuMax} label={v => pct(v)} ariaLabel="Processeur sur la dernière heure" height={120} />}
        </div>
        <h2 style={{ ...H2, padding: '20px 16px 8px' }}>Dernières sauvegardes</h2>
        {backupError && <div style={{ padding: '0 16px 8px' }}><Unread text={backupError} /></div>}
        <div style={{ borderTop: '1px solid var(--line)', background: 'var(--surf)' }}>
          {lastBackups.length === 0 && backups !== null && !backupError && (
            <p style={{ margin: 0, padding: '14px 16px', fontSize: 15, color: 'var(--mut)' }}>Aucune sauvegarde.</p>
          )}
          {lastBackups.slice(0, 2).map(b => (
            <button key={b.volid} type="button" className="li" onClick={onBackups} style={{ width: '100%', textAlign: 'left', font: 'inherit' }}>
              <span style={{ flexGrow: 1, fontSize: 15 }}>{dayDate(b.ctime)}</span>
              <span style={{ fontSize: 13, color: 'var(--mut)' }}>{fr(b.size / GB)} Go</span>
            </button>
          ))}
        </div>
        {text && <>
          <h2 style={{ ...H2, padding: '20px 16px 8px' }}>Note</h2>
          <p style={{ margin: 0, padding: '0 16px 24px', fontSize: 15, lineHeight: 1.5, color: 'var(--ink2)', whiteSpace: 'pre-line' }}>{text}</p>
        </>}
      </div>
    </>
  )
}

function Stat({ label, value, fallback, right, bottom }: { label: string; value: string; fallback: string; right?: boolean; bottom?: boolean }) {
  return (
    <div style={{ padding: '14px 16px', borderRight: right ? '1px solid var(--line2)' : undefined, borderBottom: bottom ? '1px solid var(--line2)' : undefined }}>
      <div style={{ fontSize: 13, color: 'var(--mut)' }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 500, marginTop: 2 }}>{value || <span style={{ color: 'var(--mut)' }}>{fallback}</span>}</div>
    </div>
  )
}
