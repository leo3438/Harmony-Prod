import { useState, FormEvent, useEffect } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { Loader2, Lock, Eye, EyeOff, ShieldCheck, ExternalLink } from 'lucide-react'
import { login } from '../api/auth'
import { getOidcStatus, oidcLoginUrl, openOidcSession } from '../api/oidcSettings'
import { errorMessage } from '../api/errors'
import { useAuthStore } from '../store/authStore'

const SSO_ERRORS: Record<string, string> = {
  unavailable: "Le SSO n'est pas disponible",
  expired: 'Connexion SSO expirée, recommencez',
  refused: 'Connexion refusée par le fournisseur SSO',
  failed: "Le fournisseur SSO n'a pas confirmé votre identité",
  unverified: "Le fournisseur SSO n'a pas vérifié votre adresse e-mail",
  not_allowed: "Votre adresse e-mail n'est pas autorisée",
  account_exists: 'Un compte local porte déjà votre adresse e-mail',
}

export default function Login() {
  const navigate  = useNavigate()
  const location  = useLocation()
  const setAuth   = useAuthStore(s => s.setAuth)

  const from = (location.state as { from?: { pathname: string } })?.from?.pathname ?? '/'

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPw,   setShowPw]   = useState(false)
  const [loading,  setLoading]  = useState(false)
  const [error,    setError]    = useState<string | null>(null)

  // Étape 2FA
  const [totpRequired, setTotpRequired] = useState(false)
  const [totpCode,     setTotpCode]     = useState('')
  const [totpLoading,  setTotpLoading]  = useState(false)

  // OIDC SSO
  const [oidcEnabled,      setOidcEnabled]      = useState(false)
  const [oidcButtonLabel,  setOidcButtonLabel]  = useState('Se connecter avec SSO')

  useEffect(() => {
    getOidcStatus().then(status => {
      setOidcEnabled(status.enabled)
      setOidcButtonLabel(status.button_label || 'Se connecter avec SSO')
    }).catch(() => {})
  }, [])

  // Back from the SSO provider
  useEffect(() => {
    const result = new URLSearchParams(window.location.hash.slice(1))
    const refused = result.get('sso_error')
    if (!refused && result.get('sso') !== 'ok') return
    // Read once: neither a reload nor a second run of this effect starts it again
    window.history.replaceState(window.history.state, '', window.location.pathname)
    if (refused) {
      setError(SSO_ERRORS[refused] ?? 'Connexion SSO impossible')
      return
    }
    openOidcSession()
      .then(resp => {
        setAuth(resp.token, resp.user)
        navigate('/', { replace: true })
      })
      .catch(e => setError(errorMessage(e)))
  }, [navigate, setAuth])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!username || !password) return
    setLoading(true)
    setError(null)
    try {
      const resp = await login(username, password)
      setAuth(resp.token, resp.user)
      // Redirection portail client si rôle client
      if (resp.user.role === 'client') {
        navigate('/portal', { replace: true })
      } else {
        navigate(from, { replace: true })
      }
    } catch (err: unknown) {
      // Vérifier si le backend indique que le TOTP est requis
      const axiosErr = err as { response?: { data?: { totp_required?: boolean; error?: string } } }
      if (axiosErr?.response?.data?.totp_required) {
        // Stocker le contexte pour après validation TOTP
        // On ne peut pas avoir le token ici car le login n'est pas complet côté backend
        // On garde juste les credentials pour renvoyer avec le code TOTP
        setTotpRequired(true)
        setError(null)
      } else {
        setError(errorMessage(err))
      }
    } finally {
      setLoading(false)
    }
  }

  const handleTotpVerify = async (e: FormEvent) => {
    e.preventDefault()
    if (!totpCode || totpCode.length < 6) return
    setTotpLoading(true)
    setError(null)
    try {
      // Ré-envoyer le login avec le code TOTP inclus
      const resp = await login(username, password, totpCode)
      setAuth(resp.token, resp.user)
      navigate(from, { replace: true })
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setTotpLoading(false)
    }
  }

  // Écran TOTP
  if (totpRequired) {
    return (
      <div
        className="min-h-screen flex items-center justify-center"
        style={{ backgroundColor: '#080812' }}
      >
        <div className="w-full max-w-sm">
          <div className="text-center mb-8">
            <div className="w-14 h-14 rounded-2xl bg-harmony-600 flex items-center justify-center mx-auto mb-4">
              <ShieldCheck className="text-white" size={24} />
            </div>
            <h1 className="text-2xl font-bold text-white">
              Vérification <span className="text-harmony-400">2FA</span>
            </h1>
            <p className="text-sm text-gray-500 mt-1">Entrez le code de votre application</p>
          </div>

          <div
            className="rounded-2xl p-8 space-y-5"
            style={{ backgroundColor: '#0d0d18', border: '1px solid #2a2a4a' }}
          >
            <form onSubmit={handleTotpVerify} className="space-y-4">
              <div>
                <label className="block text-xs text-gray-400 mb-1.5">Code à 6 chiffres</label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  value={totpCode}
                  onChange={e => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  autoFocus
                  className="w-full text-center text-2xl font-mono tracking-widest text-gray-200 rounded-lg px-3 py-3 focus:outline-none focus:ring-2 focus:ring-harmony-500"
                  style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
                />
              </div>

              {error && (
                <p className="text-sm text-red-400 flex items-center gap-1.5">
                  <Lock size={12} /> {error}
                </p>
              )}

              <button
                type="submit"
                disabled={totpLoading || totpCode.length < 6}
                className="w-full btn-primary flex items-center justify-center gap-2 py-2.5 text-sm font-medium"
              >
                {totpLoading ? <Loader2 size={15} className="animate-spin" /> : <ShieldCheck size={15} />}
                Vérifier
              </button>

              <button
                type="button"
                onClick={() => { setTotpRequired(false); setTotpCode(''); setError(null) }}
                className="w-full text-xs text-gray-500 hover:text-gray-300 transition-colors py-1"
              >
                ← Retour à la connexion
              </button>
              <p className="text-xs text-gray-500 text-center">Téléphone perdu ? Un admin peut couper la 2FA dans la page Comptes.</p>
            </form>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      className="min-h-screen flex items-center justify-center"
      style={{ backgroundColor: '#080812' }}
    >
      <div className="w-full max-w-sm">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-harmony-600 flex items-center justify-center mx-auto mb-4">
            <span className="text-white text-xl font-bold">H</span>
          </div>
          <h1 className="text-2xl font-bold text-white">
            Harmony
          </h1>
          <p className="text-sm text-gray-500 mt-1">Tableau de bord Proxmox</p>
        </div>

        {/* Card */}
        <div
          className="rounded-2xl p-8 space-y-5"
          style={{ backgroundColor: '#0d0d18', border: '1px solid #2a2a4a' }}
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs text-gray-400 mb-1.5">Nom d'utilisateur</label>
              <input
                type="text"
                value={username}
                onChange={e => setUsername(e.target.value)}
                placeholder="admin"
                autoComplete="username"
                autoFocus
                className="w-full text-gray-200 text-sm rounded-lg px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-harmony-500"
                style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
              />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1.5">Mot de passe</label>
              <div className="relative">
                <input
                  type={showPw ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  className="w-full text-gray-200 text-sm rounded-lg px-3 py-2.5 pr-10 focus:outline-none focus:ring-2 focus:ring-harmony-500"
                  style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}
                />
                <button
                  type="button"
                  onClick={() => setShowPw(v => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300"
                >
                  {showPw ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>

            {error && (
              <p className="text-sm text-red-400 flex items-center gap-1.5">
                <Lock size={12} /> {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading || !username || !password}
              className="w-full btn-primary flex items-center justify-center gap-2 py-2.5 text-sm font-medium"
            >
              {loading ? <Loader2 size={15} className="animate-spin" /> : <Lock size={15} />}
              Se connecter
            </button>
          </form>
        </div>

        {/* SSO / OIDC button */}
        {oidcEnabled && (
          <div className="rounded-2xl p-6" style={{ backgroundColor: '#0d0d18', border: '1px solid #2a2a4a', marginTop: '1rem' }}>
            <div className="flex items-center gap-2 mb-3">
              <div className="flex-1 h-px bg-gray-800" />
              <span className="text-xs text-gray-600">ou</span>
              <div className="flex-1 h-px bg-gray-800" />
            </div>
            <a
              href={oidcLoginUrl()}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium transition-colors"
              style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a', color: '#e2e8f0' }}
            >
              <ExternalLink size={14} />
              {oidcButtonLabel}
            </a>
          </div>
        )}

        <p className="text-center text-xs text-gray-600 mt-6">
          Harmony — interface Proxmox multi-cluster
        </p>
      </div>
    </div>
  )
}
