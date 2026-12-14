import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Vm } from '../../api/types'
import type { VmAction } from '../../api/machines/actions'
import { upFor } from '../../pages/machines/VirtualMachines'
import { note, specs } from './describe'
import type { VmConf } from './describe'

export interface Section { id: string; label: string }

interface Props {
  vm: Vm
  config: VmConf | null
  clusterName: string
  /** Compte autorisé à agir sur la machine */
  canAct: boolean
  /** Action en cours d'envoi */
  running: VmAction | null
  onAction: (a: VmAction) => void
  onConsole: () => void
  /** Rubriques qui ne tiennent pas dans les onglets */
  sections: Section[]
  onSection: (id: string) => void
  /** Actions qui ouvrent un panneau (cloner, tags…), réservées à qui peut agir */
  tools?: { label: string; onClick: () => void }[]
  proxmoxUrl: string
}

const ASK: Partial<Record<VmAction, { question: string; button: string }>> = {
  reboot: { question: 'Redémarrer', button: 'Redémarrer' },
  shutdown: { question: 'Arrêter', button: 'Arrêter' },
  stop: { question: 'Forcer l\'arrêt de', button: 'Forcer l\'arrêt' },
}
const RUNNING: Record<VmAction, string> = {
  start: 'Démarrage en cours', reboot: 'Redémarrage en cours', shutdown: 'Arrêt en cours',
  stop: 'Arrêt forcé en cours', suspend: 'Mise en pause en cours', resume: 'Reprise en cours',
}

/** « En marche depuis 12 jours. », « Arrêtée. », « En pause. » */
export function stateSentence(vm: Vm) {
  if (vm.status === 'running') return { text: vm.uptime ? `En marche depuis ${upFor(vm.uptime)}.` : 'En marche.', color: 'var(--ok)' }
  if (vm.status === 'stopped') return { text: 'Arrêtée.', color: 'var(--mut)' }
  if (vm.status === 'paused' || vm.status === 'suspended') return { text: 'En pause.', color: 'var(--warn)' }
  return { text: `État inconnu (${vm.status || 'aucun'}).`, color: 'var(--warn)' }
}

export function VmHeader({ vm, config, clusterName, canAct, running, onAction, onConsole, sections, onSection, proxmoxUrl, tools = [] }: Props) {
  const [asking, setAsking] = useState<VmAction | null>(null)
  const [menu, setMenu] = useState(false)
  const on = vm.status === 'running'
  const paused = vm.status === 'paused' || vm.status === 'suspended'
  const state = stateSentence(vm)
  const name = vm.name || String(vm.vmid)
  const text = note(config)
  const quote = text.length > 220 ? `${text.slice(0, 220)}…` : text

  useEffect(() => {
    if (!menu) return
    const close = (e: MouseEvent) => { if (!(e.target as Element).closest?.('[data-more]')) setMenu(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [menu])

  const act = (a: VmAction) => { setMenu(false); if (ASK[a]) setAsking(a); else onAction(a) }
  const confirm = () => { const a = asking!; setAsking(null); onAction(a) }

  const more = (
    <div data-more style={{ position: 'relative' }}>
      <button type="button" className="btn" aria-label="Autres actions" aria-expanded={menu} aria-haspopup="menu"
        onClick={() => setMenu(m => !m)} style={{ padding: '0 14px' }}>Plus</button>
      {menu && (
        <div role="menu" className="pop" style={{ position: 'absolute', right: 0, top: 42, zIndex: 30, minWidth: 220, padding: 4,
          background: 'var(--surf)', border: '1px solid var(--ctl)', borderRadius: 4, boxShadow: '0 8px 24px var(--shadow)' }}>
          {canAct && on && <MenuItem onClick={() => act('stop')}>Forcer l'arrêt</MenuItem>}
          {canAct && on && <MenuItem onClick={() => act('suspend')}>Mettre en pause</MenuItem>}
          {canAct && paused && <MenuItem onClick={() => act('resume')}>Reprendre</MenuItem>}
          {canAct && tools.map(tool => <MenuItem key={tool.label} onClick={() => { setMenu(false); tool.onClick() }}>{tool.label}</MenuItem>)}
          <a role="menuitem" className="nav" href={proxmoxUrl} target="_blank" rel="noopener noreferrer">Ouvrir dans Proxmox</a>
          {sections.length > 0 && <div style={{ borderTop: '1px solid var(--line2)', margin: '4px 0' }} />}
          {sections.map(s => <MenuItem key={s.id} onClick={() => { setMenu(false); onSection(s.id) }}>{s.label}</MenuItem>)}
        </div>
      )}
    </div>
  )

  const question = asking && (
    <>
      {ASK[asking]!.question} {name} maintenant ?
      {quote && <> Note de cette machine : « {quote} »</>}
    </>
  )

  return (
    <>
      <div className="hidden md:block" style={{ fontSize: 14, color: 'var(--mut)' }}>
        <Link to="/vms">Machines</Link> / {name}
      </div>

      <div className="flex flex-wrap items-start" style={{ gap: 16 }}>
        <div style={{ flex: '1 1 420px', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <h1 style={{ margin: 0, fontSize: 26, fontWeight: 600, overflowWrap: 'anywhere' }}>{name}</h1>
          <p style={{ margin: 0, fontSize: 15, color: 'var(--ink2)', lineHeight: 1.5 }}>
            {running
              ? <span style={{ color: 'var(--warn)', fontWeight: 500 }} className="inline-flex items-center gap-2"><span className="spin" aria-hidden="true" />{RUNNING[running]}.</span>
              : <span style={{ color: state.color, fontWeight: 500 }}>{state.text}</span>}{' '}
            <span className="hidden md:inline">{specs(vm, config, clusterName)}</span>
            <span className="block md:hidden" style={{ fontSize: 14, color: 'var(--mut)' }}>
              {vm.type === 'lxc' ? 'Conteneur' : 'VM'} {vm.vmid} sur {vm.node}, cluster {clusterName}
            </span>
          </p>
        </div>

        {/* Ordinateur : boutons, ou confirmation à leur place */}
        {asking ? (
          <div className="in hidden md:flex flex-col" role="alertdialog" aria-label="Confirmer"
            style={{ flex: '0 1 420px', gap: 12, padding: '14px 16px', border: '1px solid var(--ctl)', borderRadius: 4, background: 'var(--surf)' }}>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>{question}</p>
            <div className="flex" style={{ gap: 8 }}>
              <button type="button" className={asking === 'stop' ? 'btn bd' : 'btn bp'} onClick={confirm}>{ASK[asking]!.button}</button>
              <button type="button" className="btn" onClick={() => setAsking(null)}>Annuler</button>
            </div>
          </div>
        ) : (
          <div className="hidden md:flex flex-wrap" style={{ gap: 8 }}>
            {on && <button type="button" className="btn bp" onClick={onConsole}>Ouvrir la console</button>}
            {canAct && !on && !paused && <button type="button" className="btn bp" disabled={!!running} onClick={() => act('start')}>Démarrer</button>}
            {canAct && on && <button type="button" className="btn" disabled={!!running} onClick={() => act('reboot')}>Redémarrer</button>}
            {canAct && on && <button type="button" className="btn" disabled={!!running} onClick={() => act('shutdown')}>Arrêter</button>}
            {more}
          </div>
        )}
      </div>

      <div className="md:hidden flex flex-col" style={{ gap: 8 }}>
        {on && <button type="button" className="btn bp" onClick={onConsole}>Ouvrir la console</button>}
        {canAct && !on && !paused && <button type="button" className="btn bp" disabled={!!running} onClick={() => act('start')}>Démarrer</button>}
        <div className="flex" style={{ gap: 8 }}>
          {canAct && on && <button type="button" className="btn" style={{ flex: '1 1 0' }} disabled={!!running} onClick={() => act('reboot')}>Redémarrer</button>}
          {canAct && on && <button type="button" className="btn" style={{ flex: '1 1 0' }} disabled={!!running} onClick={() => act('shutdown')}>Arrêter</button>}
          {more}
        </div>
      </div>

      {asking && (
        <div className="md:hidden">
          <div className="fade" style={{ position: 'fixed', inset: 0, background: 'var(--scrim)', zIndex: 40 }} onClick={() => setAsking(null)} />
          <div className="up" role="alertdialog" aria-label="Confirmer"
            style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 41, padding: '10px 16px 24px', borderRadius: '12px 12px 0 0',
              background: 'var(--surf)', boxShadow: '0 -8px 24px var(--shadow)', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ width: 36, height: 4, borderRadius: 2, background: 'var(--ctl)', alignSelf: 'center' }} />
            <h2 style={{ margin: '4px 0 0', fontSize: 18, fontWeight: 600 }}>{ASK[asking]!.question} {name} ?</h2>
            {quote && <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: 'var(--ink2)' }}>Note de cette machine : « {quote} »</p>}
            <button type="button" className={asking === 'stop' ? 'btn bd' : 'btn bp'} onClick={confirm}>{ASK[asking]!.button} maintenant</button>
            <button type="button" className="btn" onClick={() => setAsking(null)}>Annuler</button>
          </div>
        </div>
      )}
    </>
  )
}

function MenuItem({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" role="menuitem" className="nav" onClick={onClick}
      style={{ width: '100%', textAlign: 'left', background: 'none', border: 0, fontFamily: 'inherit', cursor: 'pointer' }}>
      {children}
    </button>
  )
}
