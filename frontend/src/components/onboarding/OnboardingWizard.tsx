import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle, ChevronRight, ChevronLeft, X, Server, Mail, BookOpen, Shield, Rocket } from 'lucide-react'

const CARD = { backgroundColor: '#16162a', border: '1px solid #2a2a4a' }
const INPUT = { backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }

const STEPS = [
  { icon: Rocket,   title: 'Bienvenue sur ArmonyProx',       sub: 'La plateforme de gestion multi-cluster Proxmox' },
  { icon: Server,   title: 'Connecter un cluster Proxmox',   sub: 'Ajoutez votre premier hyperviseur' },
  { icon: Mail,     title: 'Configurer les notifications',   sub: 'Recevez les alertes par email' },
  { icon: BookOpen, title: 'Créer votre premier runbook',    sub: 'Documentez vos procédures opérationnelles' },
  { icon: Shield,   title: 'Tour rapide des fonctionnalités',sub: "Découvrez ce qu'ArmonyProx peut faire" },
  { icon: CheckCircle, title: 'Vous êtes prêt !',           sub: 'Tout est configuré, bonne gestion !' },
]

const FEATURES = [
  { icon: '🖥', label: 'VMs & LXC',        desc: 'Gérez toutes vos machines virtuelles et conteneurs' },
  { icon: '📊', label: 'Dashboard live',   desc: 'Métriques en temps réel, CPU, RAM, réseau' },
  { icon: '🔐', label: 'SSL & SSH Keys',   desc: 'Inventaire et alertes d\'expiration automatiques' },
  { icon: '📋', label: 'Runbooks & DR',    desc: 'Procédures documentées et plans de reprise' },
  { icon: '📈', label: 'SLA & Uptime',     desc: 'Suivi de disponibilité par VM sur 7/30/90 jours' },
  { icon: '🔧', label: 'Patch Manager',    desc: 'État des mises à jour sécurité par nœud' },
]

interface Props {
  onClose: () => void
}

export function OnboardingWizard({ onClose }: Props) {
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  const [clusterForm, setClusterForm] = useState({ name: '', host: '', user: 'root@pam', password: '' })
  const [smtpForm, setSmtpForm] = useState({ host: '', port: '587', user: '', password: '', from: '' })
  const [runbookTitle, setRunbookTitle] = useState('Procédure de redémarrage urgence')

  const isLast = step === STEPS.length - 1
  const StepIcon = STEPS[step].icon

  const finish = () => {
    localStorage.setItem('armony-onboarding-done', '1')
    onClose()
    navigate('/')
  }

  const renderStepContent = () => {
    switch (step) {
      case 0:
        return (
          <div className="space-y-4 text-center">
            <div className="w-20 h-20 rounded-2xl bg-armony-500/20 flex items-center justify-center mx-auto">
              <Rocket size={40} className="text-armony-400" />
            </div>
            <p className="text-gray-300 text-sm leading-relaxed max-w-sm mx-auto">
              ArmonyProx est votre tableau de bord unifié pour gérer plusieurs clusters Proxmox,
              surveiller la santé de vos VMs et automatiser vos opérations sysadmin.
            </p>
            <div className="grid grid-cols-2 gap-2 text-left mt-4">
              {[
                '✅ Multi-cluster Proxmox',
                '✅ Alertes SSL & patches',
                '✅ Runbooks & Plans DR',
                '✅ Portail client intégré',
              ].map(f => (
                <div key={f} className="text-xs text-gray-400 px-3 py-2 rounded-lg" style={{ backgroundColor: '#0f0f1a' }}>
                  {f}
                </div>
              ))}
            </div>
          </div>
        )

      case 1:
        return (
          <div className="space-y-3">
            <p className="text-xs text-gray-500 text-center">Vous pouvez passer cette étape et ajouter un cluster plus tard depuis Paramètres.</p>
            {[
              { key: 'name', label: 'Nom du cluster', placeholder: 'Production' },
              { key: 'host', label: 'Adresse IP / Hostname', placeholder: '192.168.1.10' },
              { key: 'user', label: 'Utilisateur API', placeholder: 'root@pam' },
              { key: 'password', label: 'Mot de passe', placeholder: '••••••••', type: 'password' },
            ].map(({ key, label, placeholder, type }) => (
              <div key={key}>
                <label className="text-xs text-gray-400 block mb-1">{label}</label>
                <input
                  type={type || 'text'}
                  placeholder={placeholder}
                  value={(clusterForm as Record<string, string>)[key]}
                  onChange={e => setClusterForm(p => ({ ...p, [key]: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none focus:ring-1 focus:ring-armony-500"
                  style={INPUT}
                />
              </div>
            ))}
          </div>
        )

      case 2:
        return (
          <div className="space-y-3">
            <p className="text-xs text-gray-500 text-center">Recevez des alertes SSL, patches et SLA par email. Passez si vous configurez ça plus tard.</p>
            {[
              { key: 'host', label: 'Serveur SMTP', placeholder: 'smtp.gmail.com' },
              { key: 'port', label: 'Port', placeholder: '587' },
              { key: 'user', label: 'Utilisateur', placeholder: 'user@gmail.com' },
              { key: 'password', label: 'Mot de passe / App password', placeholder: '••••••••', type: 'password' },
              { key: 'from', label: 'Expéditeur', placeholder: 'armony@mondomaine.com' },
            ].map(({ key, label, placeholder, type }) => (
              <div key={key}>
                <label className="text-xs text-gray-400 block mb-1">{label}</label>
                <input
                  type={type || 'text'}
                  placeholder={placeholder}
                  value={(smtpForm as Record<string, string>)[key]}
                  onChange={e => setSmtpForm(p => ({ ...p, [key]: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none focus:ring-1 focus:ring-armony-500"
                  style={INPUT}
                />
              </div>
            ))}
          </div>
        )

      case 3:
        return (
          <div className="space-y-3">
            <p className="text-xs text-gray-500 text-center">Créez votre premier runbook pour documenter une procédure. Modifiable à tout moment.</p>
            <div>
              <label className="text-xs text-gray-400 block mb-1">Titre du runbook</label>
              <input
                value={runbookTitle}
                onChange={e => setRunbookTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none focus:ring-1 focus:ring-armony-500"
                style={INPUT}
              />
            </div>
            <div className="rounded-xl p-4 space-y-2" style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}>
              <p className="text-xs text-gray-400">Modèle de contenu :</p>
              <pre className="text-xs text-gray-500 whitespace-pre-wrap font-mono leading-relaxed">
{`## Contexte
Décrire quand ce runbook s'applique.

## Étapes
1. Vérifier l'état du service
2. Analyser les logs
3. Appliquer le correctif
4. Valider la reprise

## Contacts
- On-call : équipe SRE`}
              </pre>
            </div>
          </div>
        )

      case 4:
        return (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              {FEATURES.map(f => (
                <div key={f.label} className="rounded-xl p-3 space-y-1" style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}>
                  <div className="flex items-center gap-2">
                    <span className="text-lg">{f.icon}</span>
                    <span className="text-xs font-semibold text-white">{f.label}</span>
                  </div>
                  <p className="text-[10px] text-gray-500 leading-relaxed">{f.desc}</p>
                </div>
              ))}
            </div>
            <p className="text-[10px] text-gray-600 text-center">Toutes les features sont accessibles depuis le menu de gauche, organisées par groupes.</p>
          </div>
        )

      case 5:
        return (
          <div className="space-y-4 text-center">
            <div className="w-20 h-20 rounded-full bg-emerald-500/20 flex items-center justify-center mx-auto">
              <CheckCircle size={40} className="text-emerald-400" />
            </div>
            <p className="text-gray-300 text-sm leading-relaxed">
              Votre espace ArmonyProx est prêt. Vous pouvez maintenant gérer vos clusters, surveiller vos VMs et automatiser vos opérations.
            </p>
            <div className="space-y-2 text-left">
              {[
                { label: 'Utiliser ⌘K', desc: 'Recherche globale rapide' },
                { label: 'Sidebar → Opérations', desc: 'Accéder aux 10 outils sysadmin' },
                { label: 'Dashboard', desc: 'Vue d\'ensemble en temps réel' },
              ].map(tip => (
                <div key={tip.label} className="flex items-start gap-3 px-3 py-2 rounded-lg" style={{ backgroundColor: '#0f0f1a' }}>
                  <CheckCircle size={12} className="text-emerald-400 mt-0.5 flex-shrink-0" />
                  <div>
                    <span className="text-xs font-medium text-white">{tip.label}</span>
                    <span className="text-xs text-gray-500"> — {tip.desc}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )

      default:
        return null
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(4px)' }}>
      <div className="w-full max-w-lg rounded-2xl overflow-hidden shadow-2xl" style={CARD}>
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b" style={{ borderColor: '#2a2a4a', backgroundColor: '#0d0d18' }}>
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-armony-500/20 flex items-center justify-center">
              <StepIcon size={16} className="text-armony-400" />
            </div>
            <div>
              <p className="text-sm font-semibold text-white">{STEPS[step].title}</p>
              <p className="text-xs text-gray-500">{STEPS[step].sub}</p>
            </div>
          </div>
          <button onClick={onClose} className="text-gray-600 hover:text-gray-300 transition-colors">
            <X size={18} />
          </button>
        </div>

        {/* Progress bar */}
        <div className="h-1 w-full" style={{ backgroundColor: '#2a2a4a' }}>
          <div className="h-full bg-armony-500 transition-all duration-300"
            style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
        </div>

        {/* Step dots */}
        <div className="flex justify-center gap-2 pt-4 px-6">
          {STEPS.map((_, i) => (
            <button key={i} onClick={() => setStep(i)}
              className="rounded-full transition-all"
              style={{
                width: i === step ? 20 : 8, height: 8,
                backgroundColor: i <= step ? '#6366f1' : '#2a2a4a'
              }}
            />
          ))}
        </div>

        {/* Content */}
        <div className="px-6 py-5 min-h-[300px]">
          {renderStepContent()}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 pb-5">
          <button
            onClick={() => step > 0 ? setStep(s => s - 1) : onClose()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-gray-200 transition-colors"
            style={INPUT}
          >
            {step > 0 ? <><ChevronLeft size={14} /> Retour</> : 'Passer'}
          </button>
          <div className="flex items-center gap-2">
            <span className="text-xs text-gray-600">{step + 1} / {STEPS.length}</span>
            {isLast ? (
              <button onClick={finish} className="flex items-center gap-2 px-4 py-1.5 rounded-lg text-sm btn-primary">
                <Rocket size={13} /> Commencer !
              </button>
            ) : (
              <button onClick={() => setStep(s => s + 1)} className="flex items-center gap-2 px-4 py-1.5 rounded-lg text-sm btn-primary">
                {step === 1 && !clusterForm.host ? 'Passer' : 'Suivant'} <ChevronRight size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
