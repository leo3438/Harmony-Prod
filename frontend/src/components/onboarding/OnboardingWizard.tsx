import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAppStore } from '../../store/appStore'
import { Logo } from '../layout/icons'

const DONE_KEY = 'harmony-onboarding-done'
const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform)

interface Step { title: string; body: ReactNode; action?: { label: string; to: string } }

const Kbd = ({ children }: { children: ReactNode }) => (
  <span className="mono" style={{ fontSize: 13, padding: '1px 6px', border: '1px solid var(--ctl)', borderRadius: 3, background: 'var(--side)' }}>{children}</span>
)

const List = ({ items }: { items: [string, string][] }) => (
  <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '8px 16px', fontSize: 14 }}>
    {items.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt style={{ fontWeight: 500 }}>{k}</dt><dd style={{ margin: 0, color: 'var(--ink2)' }}>{v}</dd></div>)}
  </dl>
)

const P = ({ children }: { children: ReactNode }) => <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55, color: 'var(--ink2)' }}>{children}</p>

/** Short tour shown once, at the first visit */
export function OnboardingWizard({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const clusters = useAppStore(s => s.clusters)
  const [step, setStep] = useState(0)
  const [dir, setDir] = useState(1)

  const steps: Step[] = [
    {
      title: 'Bienvenue sur Harmony',
      body: <P>Harmony réunit vos clusters Proxmox sur une seule page : l'état des machines, les sauvegardes, les alertes et ce qu'il reste à traiter. Ce tour prend une minute.</P>,
    },
    {
      title: 'Ajouter un cluster',
      body: clusters.length > 0
        ? <P>Harmony suit déjà {clusters.length > 1 ? `${clusters.length} clusters` : 'un cluster'}. Vous pourrez en ajouter d'autres depuis Réglages.</P>
        : <P>Pour commencer, indiquez l'adresse d'un serveur Proxmox et un jeton d'API. Harmony teste la connexion avant d'enregistrer quoi que ce soit.</P>,
      action: clusters.length === 0 ? { label: 'Ajouter un cluster', to: '/add-cluster' } : undefined,
    },
    {
      title: 'Le menu',
      body: <List items={[
        ["Vue d'ensemble", 'Ce qui demande votre attention, puis l’état de chaque cluster.'],
        ['Machines', 'Toutes les VM et conteneurs, avec des actions sur plusieurs à la fois.'],
        ['Nœuds', 'Les serveurs physiques et leur charge.'],
        ['Sauvegardes', 'Les sauvegardes existantes, à restaurer en un clic.'],
        ['Alertes', 'Les seuils dépassés et leurs règles.'],
      ]} />,
    },
    {
      title: 'Tout le reste',
      body: <>
        <P>Harmony a bien plus de pages que le menu : pare-feu, certificats, tâches cron, plans de reprise… Deux façons de les trouver :</P>
        <List items={[
          [isMac ? '⌘ K' : 'Ctrl K', 'Tapez un mot, par exemple « pare-feu » ou le nom d’une machine.'],
          ['Toutes les pages', 'Le lien sous le menu les range par thème.'],
        ]} />
      </>,
    },
    {
      title: 'Être prévenu',
      body: <P>Les alertes s'affichent dans Harmony. Pour les recevoir aussi par e-mail, Slack ou Discord, ajoutez un canal de notification.</P>,
      action: { label: 'Régler les notifications', to: '/notifications' },
    },
  ]

  const last = step === steps.length - 1
  const close = () => { localStorage.setItem(DONE_KEY, '1'); onClose() }
  const go = (n: number) => { setDir(n > step ? 1 : -1); setStep(n) }
  const open = (to: string) => { close(); navigate(to) }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
      if (e.key === 'ArrowRight' && !last) go(step + 1)
      if (e.key === 'ArrowLeft' && step > 0) go(step - 1)
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })

  const s = steps[step]
  return (
    <div className="fade" style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, background: 'var(--scrim)' }}>
      <div role="dialog" aria-modal="true" aria-labelledby="tour-title" className="pop"
        style={{ width: '100%', maxWidth: 520, background: 'var(--surf)', border: '1px solid var(--line)', borderRadius: 6, boxShadow: '0 16px 48px var(--shadow)', overflow: 'hidden' }}>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '18px 22px 0' }}>
          <Logo size={20} />
          <span style={{ fontSize: 13, color: 'var(--mut)', flexGrow: 1 }}>Étape {step + 1} sur {steps.length}</span>
          <button type="button" onClick={close} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', fontSize: 13, color: 'var(--mut)', fontFamily: 'inherit' }}>
            Fermer
          </button>
        </div>

        {/* Une seule barre : un segment par étape */}
        <div aria-hidden="true" style={{ display: 'flex', gap: 4, padding: '12px 22px 0' }}>
          {steps.map((_, i) => (
            <button key={i} type="button" tabIndex={-1} onClick={() => go(i)}
              style={{ flex: 1, height: 3, border: 0, padding: 0, borderRadius: 2, cursor: 'pointer', background: 'var(--line)', position: 'relative', overflow: 'hidden' }}>
              <span style={{ position: 'absolute', inset: 0, background: 'var(--acc)', transformOrigin: 'left',
                transform: `scaleX(${i <= step ? 1 : 0})`, transition: 'transform .3s cubic-bezier(.3,.7,.2,1)' }} />
            </button>
          ))}
        </div>

        <div key={step} className="tour-step" style={{ padding: '22px 22px 8px', minHeight: 230, display: 'flex', flexDirection: 'column', gap: 14,
          animationName: dir > 0 ? 'tourNext' : 'tourBack' }}>
          <h2 id="tour-title" style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>{s.title}</h2>
          {s.body}
          {s.action && (
            <div><button type="button" className="btn" onClick={() => open(s.action!.to)}>{s.action.label}</button></div>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 22px 20px' }}>
          {step > 0
            ? <button type="button" className="btn" onClick={() => go(step - 1)}>Retour</button>
            : <button type="button" className="btn" style={{ borderColor: 'transparent', background: 'none' }} onClick={close}>Passer le tour</button>}
          <span style={{ flexGrow: 1 }} />
          <span className="hidden md:inline" style={{ fontSize: 12, color: 'var(--faint)' }}><Kbd>←</Kbd> <Kbd>→</Kbd></span>
          {last
            ? <button type="button" className="btn bp" onClick={close}>Commencer</button>
            : <button type="button" className="btn bp" onClick={() => go(step + 1)}>Suivant</button>}
        </div>
      </div>
    </div>
  )
}
