import { useState, useEffect } from 'react'
import { Copy, CheckCircle } from '../../components/ui/icon'
import { getTotpSetup, confirmTotp, disableTotp } from '../../api/access/auth'
import type { TotpSetupData } from '../../api/access/auth'
import { LoadError } from '../../components/ui/LoadError'
import { errorMessage } from '../../api/errors'
import { useAppStore } from '../../store/appStore'

function PasswordField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="block text-sm" style={{ color: 'var(--ink2)' }}>
      Votre mot de passe
      <input
        type="password"
        value={value}
        onChange={e => onChange(e.target.value)}
        autoComplete="current-password"
        className="field block mt-1.5 w-full max-w-xs"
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
    <section className="flex flex-col" style={{ gap: 12 }} aria-labelledby="totp-title">
      <h2 id="totp-title" style={{ fontSize: 17, fontWeight: 600 }}>Double authentification</h2>
      <LoadError message={loadError} />
      {hasTotp === null && !loadError && <p style={{ color: 'var(--mut)' }}>Chargement…</p>}

      {hasTotp === false && !setupData && (
        <>
          <p style={{ color: 'var(--ink2)', maxWidth: 640 }}>
            Désactivée. Une fois activée, Harmony demande à chaque connexion un code à 6 chiffres donné par une
            application comme Aegis ou Google Authenticator. Votre compte reste protégé même si le mot de passe fuite.
          </p>
          <div><button onClick={handleActivate} disabled={loading} className="btn bp">{loading ? 'Préparation…' : 'Activer'}</button></div>
        </>
      )}

      {setupData && !hasTotp && (
        <div className="flex flex-col md:flex-row" style={{ gap: 24 }}>
          <img src={setupData.qr_image_b64} alt="QR code à scanner" width={180} height={180}
            style={{ border: '1px solid var(--line)', borderRadius: 4, background: '#fff', flexShrink: 0 }} />
          <div className="flex flex-col" style={{ gap: 12, maxWidth: 480 }}>
            <p style={{ color: 'var(--ink2)' }}>Scannez ce code avec votre application, ou saisissez la clé à la main :</p>
            <div className="flex items-center" style={{ gap: 8 }}>
              <code className="mono" style={{ fontSize: 13, wordBreak: 'break-all' }}>{setupData.secret}</code>
              <button type="button" className="btn" onClick={() => handleCopy(setupData.secret)} aria-label="Copier la clé"
                style={{ height: 30, padding: '0 8px' }}>
                {copied ? <CheckCircle key="ok" size={16} /> : <Copy key="copy" size={16} />}
              </button>
            </div>
            <label className="block text-sm" style={{ color: 'var(--ink2)' }}>
              Code à 6 chiffres
              <input type="text" inputMode="numeric" pattern="[0-9]*" maxLength={6} value={confirmCode}
                onChange={e => setConfirmCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456" className="field block mt-1.5 w-32 font-mono" />
            </label>
            <PasswordField value={password} onChange={setPassword} />
            <div className="flex" style={{ gap: 8 }}>
              <button onClick={handleConfirm} disabled={confirmCode.length < 6 || !password || confirmLoading} className="btn bp">
                {confirmLoading ? 'Vérification…' : "Confirmer l'activation"}
              </button>
              <button className="btn" onClick={() => { setSetupData(null); setConfirmCode(''); setPassword('') }}>Annuler</button>
            </div>
          </div>
        </div>
      )}

      {hasTotp === true && !setupData && (
        <>
          <p style={{ color: 'var(--ink2)', maxWidth: 640 }}>
            <span style={{ color: 'var(--ok)', fontWeight: 500 }}>Activée.</span> Un code vous est demandé à chaque connexion.
            Pour la couper, confirmez avec votre mot de passe.
          </p>
          <PasswordField value={password} onChange={setPassword} />
          <div>
            <button onClick={handleDisable} disabled={!password || disableLoading} className="btn bd">
              {disableLoading ? 'Désactivation…' : 'Désactiver'}
            </button>
          </div>
        </>
      )}
    </section>
  )
}
