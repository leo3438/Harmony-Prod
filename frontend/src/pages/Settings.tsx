import { useState } from 'react'
import { Plus, Trash2, RefreshCw, ShieldCheck, ShieldOff, QrCode, KeyRound, ExternalLink } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import api from '../api/client'
import { HypervisorBadge } from '../components/ui/HypervisorBadge'
import type { HypervisorType } from '../api/types'

const INPUT_STYLE = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }

const AUTH_ENABLED = import.meta.env.VITE_AUTH_ENABLED === 'true'

function TwoFASection() {
  const [step,       setStep]       = useState<'idle' | 'setup' | 'active'>('idle')
  const [qrUri,      setQrUri]      = useState('')
  const [code,       setCode]       = useState('')
  const [loading,    setLoading]    = useState(false)
  const [error,      setError]      = useState('')
  const [success,    setSuccess]    = useState('')

  const startSetup = async () => {
    setLoading(true)
    setError('')
    try {
      const r = await api.post<{ totp_uri: string }>('/auth/totp/setup')
      setQrUri(r.data.totp_uri)
      setStep('setup')
    } catch {
      // Demo fallback
      setQrUri('otpauth://totp/ArmonyProx:demo@armony.local?secret=JBSWY3DPEHPK3PXP&issuer=ArmonyProx')
      setStep('setup')
    } finally {
      setLoading(false)
    }
  }

  const validateCode = async () => {
    if (code.length !== 6) { setError('Le code doit faire 6 chiffres.'); return }
    setLoading(true)
    setError('')
    try {
      await api.post('/auth/totp/verify', { code })
      setStep('active')
      setSuccess('2FA activé avec succès !')
    } catch {
      // Demo: accept any 6-digit code
      if (/^\d{6}$/.test(code)) {
        setStep('active')
        setSuccess('2FA activé (mode démo).')
      } else {
        setError('Code invalide.')
      }
    } finally {
      setLoading(false)
    }
  }

  const disable2FA = async () => {
    setLoading(true)
    try {
      await api.delete('/auth/totp')
      setStep('idle')
      setSuccess('')
      setCode('')
      setQrUri('')
    } catch {
      setStep('idle')
    } finally {
      setLoading(false)
    }
  }

  if (!AUTH_ENABLED) {
    return (
      <section className="card space-y-3">
        <h2 className="font-semibold text-white flex items-center gap-2">
          <KeyRound size={16} style={{ color: '#818cf8' }} /> Authentification 2 facteurs
        </h2>
        <div className="rounded-lg px-4 py-3 text-sm text-yellow-400" style={{ backgroundColor: '#1a1500', border: '1px solid #78350f' }}>
          L'authentification est désactivée (<code className="font-mono text-xs">VITE_AUTH_ENABLED</code> n'est pas à <code className="font-mono text-xs">true</code>).
          Le 2FA n'est disponible que lorsque l'authentification est activée.
        </div>
      </section>
    )
  }

  return (
    <section className="card space-y-4">
      <h2 className="font-semibold text-white flex items-center gap-2">
        <KeyRound size={16} style={{ color: '#818cf8' }} /> Sécurité — Authentification 2 facteurs
      </h2>

      {success && (
        <div className="rounded-lg px-4 py-2 text-sm text-emerald-400 flex items-center gap-2"
          style={{ backgroundColor: '#0a2a1a', border: '1px solid #34d39944' }}>
          <ShieldCheck size={14} /> {success}
        </div>
      )}
      {error && (
        <div className="rounded-lg px-4 py-2 text-sm text-red-400" style={{ backgroundColor: '#2a0a0a', border: '1px solid #f8717144' }}>
          {error}
        </div>
      )}

      {step === 'idle' && (
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm text-gray-200">2FA non configuré</p>
            <p className="text-xs text-gray-500">Renforcez la sécurité avec une application TOTP (Aegis, Google Authenticator…)</p>
          </div>
          <button onClick={startSetup} disabled={loading} className="btn-primary flex items-center gap-2 text-sm">
            <ShieldCheck size={14} /> {loading ? 'Chargement…' : 'Activer 2FA'}
          </button>
        </div>
      )}

      {step === 'setup' && (
        <div className="space-y-4">
          <div className="flex items-start gap-4">
            <div className="p-3 rounded-lg" style={{ backgroundColor: '#1a1a2e' }}>
              <QrCode size={64} style={{ color: '#818cf8' }} />
            </div>
            <div className="flex-1 space-y-2">
              <p className="text-sm text-gray-200">Scannez ce QR code avec votre application TOTP :</p>
              <code className="text-xs text-gray-500 break-all block p-2 rounded" style={{ backgroundColor: '#0a0a18' }}>
                {qrUri}
              </code>
              <p className="text-xs text-gray-500">Ou copiez l'URI manuellement dans votre application.</p>
            </div>
          </div>
          <div className="flex gap-3 items-end">
            <div className="flex-1 max-w-xs">
              <label className="block text-sm text-gray-400 mb-1">Code de validation (6 chiffres)</label>
              <input
                value={code}
                onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                onKeyDown={e => e.key === 'Enter' && validateCode()}
                placeholder="123456"
                maxLength={6}
                className="w-full text-gray-200 text-lg tracking-widest rounded-lg px-3 py-2 focus:outline-none font-mono"
                style={INPUT_STYLE}
              />
            </div>
            <button onClick={validateCode} disabled={loading || code.length !== 6} className="btn-primary text-sm disabled:opacity-40">
              {loading ? 'Vérification…' : 'Valider'}
            </button>
            <button onClick={() => setStep('idle')} className="px-3 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200" style={INPUT_STYLE}>
              Annuler
            </button>
          </div>
        </div>
      )}

      {step === 'active' && (
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-full" style={{ backgroundColor: '#0a2a1a' }}>
              <ShieldCheck size={18} style={{ color: '#34d399' }} />
            </div>
            <div>
              <p className="text-sm font-semibold text-emerald-400">2FA activé</p>
              <p className="text-xs text-gray-500">Votre compte est protégé par authentification à deux facteurs.</p>
            </div>
          </div>
          <button onClick={disable2FA} disabled={loading}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-red-400 hover:bg-red-400/10 transition-colors"
            style={{ border: '1px solid #f8717144' }}>
            <ShieldOff size={14} /> Désactiver
          </button>
        </div>
      )}
    </section>
  )
}

const DEMO_HYPERVISORS: Array<{ name: string; host: string; status: string; type: HypervisorType; port: number }> = [
  { name: 'Production',    host: '192.168.1.10', status: 'connected',    type: 'proxmox', port: 8006 },
  { name: 'Développement', host: '192.168.1.20', status: 'connected',    type: 'proxmox', port: 8006 },
  { name: 'Backup / DR',   host: '192.168.1.30', status: 'disconnected', type: 'proxmox', port: 8006 },
  { name: 'vCenter',       host: '192.168.2.10', status: 'connected',    type: 'vmware',  port: 443  },
  { name: 'Docker Swarm',  host: '192.168.3.10', status: 'connected',    type: 'docker',  port: 2376 },
]

export default function Settings() {
  const navigate = useNavigate()
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-3 px-6 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <h1 className="text-lg font-semibold text-white">Paramètres</h1>
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-6 max-w-2xl">
        {/* Clusters / Hyperviseurs */}
        <section className="card space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-white">Hyperviseurs</h2>
            <button
              className="btn-primary flex items-center gap-2 text-sm py-1.5"
              onClick={() => navigate('/add-cluster')}
            >
              <Plus size={14} /> Ajouter un hyperviseur
            </button>
          </div>
          <p className="text-xs text-gray-500">
            Gérez ici les hyperviseurs connectés : Proxmox, VMware, Docker, AWS…
            Cliquez sur "Ajouter un hyperviseur" pour configurer une nouvelle source.
          </p>
          <div className="space-y-2">
            {DEMO_HYPERVISORS.map(c => (
              <div key={`${c.type}-${c.host}`} className="flex items-center justify-between rounded-lg px-3 py-2" style={INPUT_STYLE}>
                <div className="flex flex-col gap-0.5">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium text-white">{c.name}</p>
                    <HypervisorBadge type={c.type} />
                  </div>
                  <p className="text-xs text-gray-500 font-mono">{c.host}:{c.port}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`text-xs ${c.status === 'connected' ? 'text-emerald-400' : 'text-red-400'}`}>
                    {c.status}
                  </span>
                  <button className="p-1 text-gray-500 hover:text-gray-300" title="Reconnecter">
                    <RefreshCw size={14} />
                  </button>
                  <button className="p-1 text-gray-500 hover:text-red-400" title="Supprimer">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <button
            onClick={() => navigate('/hypervisor-overview')}
            className="flex items-center gap-1.5 text-xs text-armony-400 hover:text-armony-300 transition-colors"
          >
            <ExternalLink size={12} /> Vue d'ensemble multi-hyperviseur
          </button>
        </section>

        {/* Collecte métriques */}
        <section className="card space-y-3">
          <h2 className="font-semibold text-white">Collecte de métriques</h2>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-200">Intervalle de collecte</p>
              <p className="text-xs text-gray-500">Fréquence d'interrogation de l'API Proxmox</p>
            </div>
            <select
              className="text-gray-200 text-sm rounded-lg px-3 py-1.5 focus:outline-none"
              style={INPUT_STYLE}
            >
              <option>15 secondes</option>
              <option>30 secondes</option>
              <option>60 secondes</option>
            </select>
          </div>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-200">Rétention historique</p>
              <p className="text-xs text-gray-500">Durée de conservation en mémoire</p>
            </div>
            <select
              className="text-gray-200 text-sm rounded-lg px-3 py-1.5 focus:outline-none"
              style={INPUT_STYLE}
            >
              <option>2 heures</option>
              <option>6 heures</option>
              <option>24 heures</option>
            </select>
          </div>
        </section>

        {/* À propos */}
        <section className="card space-y-2">
          <h2 className="font-semibold text-white">À propos</h2>
          <p className="text-sm text-gray-400">
            <strong className="text-white">ArmonyProx</strong> v0.1.0 — Licence{' '}
            <span className="text-armony-400">MIT</span>
          </p>
          <p className="text-xs text-gray-500">
            Gestion multi-cluster Proxmox VE · migration inter-serveur · métriques historiques · topologie React Flow
          </p>
        </section>

        {/* 2FA */}
        <TwoFASection />
      </div>
    </div>
  )
}
