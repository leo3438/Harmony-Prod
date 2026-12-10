import { useState, useEffect } from 'react'
import { ShieldCheck, ShieldOff, Copy, CheckCircle, XCircle, Loader2, QrCode } from 'lucide-react'
import { getTotpSetup, confirmTotp, disableTotp } from '../api/auth'
import type { TotpSetupData } from '../api/auth'
import { ChangePassword } from '../components/auth/ChangePassword'
import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useAppStore } from '../store/appStore'

function PasswordField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="block text-xs text-gray-400">
      Votre mot de passe
      <input
        type="password"
        value={value}
        onChange={e => onChange(e.target.value)}
        autoComplete="current-password"
        className="block mt-1.5 w-full max-w-xs text-sm text-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-harmony-500"
        style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
      />
    </label>
  )
}

export default function TotpSetup() {
  const addToast = useAppStore(s => s.addToast)

  const [hasTotp, setHasTotp]           = useState<boolean | null>(null)
  const [setupData, setSetupData]       = useState<TotpSetupData | null>(null)
  const [loading, setLoading]           = useState(false)
  const [confirmCode, setConfirmCode]   = useState('')
  const [confirmLoading, setConfirmLoading] = useState(false)
  const [password, setPassword]         = useState('')
  const [loadError, setLoadError]       = useState<string | null>(null)
  const [copied, setCopied]             = useState(false)
  const [disableLoading, setDisableLoading] = useState(false)

  // Vérifier l'état 2FA au chargement
  useEffect(() => {
    getTotpSetup()
      .then(data => setHasTotp(data.has_totp))
      .catch(e => setLoadError(errorMessage(e)))
  }, [])

  const handleActivate = async () => {
    setLoading(true)
    try {
      const data = await getTotpSetup()
      setSetupData(data)
      setHasTotp(data.has_totp)
    } catch (e) {
      addToast(`2FA non préparé : ${errorMessage(e)}`, 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleConfirm = async () => {
    if (!setupData || !confirmCode || !password) return
    setConfirmLoading(true)
    try {
      const result = await confirmTotp(setupData.secret, confirmCode, password)
      if (result.success) {
        addToast('2FA activé avec succès !', 'success')
        setHasTotp(true)
        setSetupData(null)
        setConfirmCode('')
        setPassword('')
      } else {
        addToast(result.error ?? 'Code invalide', 'error')
      }
    } catch (e) {
      addToast(`2FA non activé : ${errorMessage(e)}`, 'error')
    } finally {
      setConfirmLoading(false)
    }
  }

  const handleDisable = async () => {
    if (!confirm('Désactiver le 2FA ? Votre compte sera moins sécurisé.')) return
    setDisableLoading(true)
    try {
      await disableTotp(password)
      addToast('2FA désactivé', 'success')
      setHasTotp(false)
      setSetupData(null)
      setPassword('')
    } catch (e) {
      addToast(`2FA non désactivé : ${errorMessage(e)}`, 'error')
    } finally {
      setDisableLoading(false)
    }
  }

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-3 px-6 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <ShieldCheck size={20} className="text-harmony-400" />
        <h1 className="text-lg font-semibold text-white">Sécurité du compte</h1>
      </div>

      <div className="flex-1 overflow-auto p-6 max-w-xl space-y-6">
        <ChangePassword />

        <h2 className="text-sm font-semibold text-white">Authentification à deux facteurs</h2>

        {/* État initial loading */}
        {loadError && <LoadError message={loadError} />}
        {hasTotp === null && !loadError && (
          <div className="flex items-center gap-3 text-gray-400">
            <Loader2 size={18} className="animate-spin" />
            Chargement…
          </div>
        )}

        {/* 2FA NON activé */}
        {hasTotp === false && !setupData && (
          <div className="space-y-4">
            <div className="card space-y-3">
              <div className="flex items-start gap-3">
                <ShieldOff size={20} className="text-gray-500 mt-0.5 flex-shrink-0" />
                <div>
                  <p className="text-white font-medium">2FA non activé</p>
                  <p className="text-sm text-gray-400 mt-1">
                    L'authentification à deux facteurs sécurise votre compte même si votre mot de passe est compromis.
                    Après activation, un code généré par votre application d'authentification vous sera demandé à chaque connexion.
                  </p>
                </div>
              </div>
            </div>

            <button
              onClick={handleActivate}
              disabled={loading}
              className="btn-primary flex items-center gap-2 px-4 py-2 text-sm font-medium"
            >
              {loading ? <Loader2 size={15} className="animate-spin" /> : <ShieldCheck size={15} />}
              Activer le 2FA
            </button>
          </div>
        )}

        {/* Setup en cours — affichage QR + confirmation */}
        {setupData && !hasTotp && (
          <div className="space-y-5">
            <div className="card space-y-4">
              <h2 className="text-white font-semibold flex items-center gap-2">
                <QrCode size={16} className="text-harmony-400" />
                Configurer votre application d'authentification
              </h2>

              <p className="text-sm text-gray-400">
                Scannez ce QR code avec <strong className="text-white">Google Authenticator</strong>, <strong className="text-white">Authy</strong>
                {' '}ou toute application compatible TOTP.
              </p>

              {/* QR Code */}
              <div className="flex justify-center py-2">
                <img
                  src={setupData.qr_image_b64}
                  alt="QR code 2FA"
                  className="rounded-lg bg-white"
                  style={{ width: 200, height: 200, border: '2px solid #2a2a4a' }}
                />
              </div>

              {/* Secret en clair */}
              <div>
                <p className="text-xs text-gray-500 mb-1.5">Secret (saisie manuelle) :</p>
                <div
                  className="flex items-center gap-2 rounded-lg px-3 py-2"
                  style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
                >
                  <code className="text-xs text-harmony-300 font-mono flex-1 break-all">{setupData.secret}</code>
                  <button
                    onClick={() => handleCopy(setupData.secret)}
                    className="text-gray-500 hover:text-harmony-400 transition-colors flex-shrink-0"
                    title="Copier"
                  >
                    {copied ? <CheckCircle size={14} className="text-emerald-400" /> : <Copy size={14} />}
                  </button>
                </div>
              </div>
            </div>

            {/* Champ de vérification */}
            <div className="card space-y-3">
              <h3 className="text-white text-sm font-medium">Confirmer l'activation</h3>
              <p className="text-xs text-gray-400">
                Entrez le code à 6 chiffres affiché dans votre application pour confirmer la configuration.
              </p>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                value={confirmCode}
                onChange={e => setConfirmCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                className="w-32 text-center text-lg font-mono text-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-harmony-500"
                style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
              />
              <PasswordField value={password} onChange={setPassword} />
              <div className="flex gap-3">
                <button
                  onClick={handleConfirm}
                  disabled={confirmCode.length < 6 || !password || confirmLoading}
                  className="btn-primary flex items-center gap-2 px-4 py-2 text-sm font-medium"
                >
                  {confirmLoading ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle size={14} />}
                  Confirmer l'activation
                </button>
                <button
                  onClick={() => { setSetupData(null); setConfirmCode(''); setPassword('') }}
                  className="px-4 py-2 text-sm text-gray-400 hover:text-white transition-colors"
                >
                  Annuler
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 2FA activé */}
        {hasTotp === true && !setupData && (
          <div className="space-y-4">
            <div className="card space-y-3">
              <div className="flex items-start gap-3">
                <ShieldCheck size={20} className="text-emerald-400 mt-0.5 flex-shrink-0" />
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-white font-medium">2FA activé</p>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-900/40 text-emerald-400 border border-emerald-900/60">
                      Actif
                    </span>
                  </div>
                  <p className="text-sm text-gray-400 mt-1">
                    L'authentification à deux facteurs est activée sur votre compte.
                    Un code TOTP vous sera demandé à chaque connexion.
                  </p>
                </div>
              </div>
            </div>

            <PasswordField value={password} onChange={setPassword} />
            <button
              onClick={handleDisable}
              disabled={!password || disableLoading}
              className="flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg text-red-400 hover:text-red-300 hover:bg-red-900/20 transition-colors border border-red-900/40"
            >
              {disableLoading ? <Loader2 size={14} className="animate-spin" /> : <XCircle size={14} />}
              Désactiver le 2FA
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
