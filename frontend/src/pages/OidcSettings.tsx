import { tint } from '../theme/colors'
import { useAppStore } from '../store/appStore'
import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useEffect, useState } from 'react'
import { Key, Save, TestTube, ExternalLink, Check, AlertCircle, Eye, EyeOff, Copy } from '../components/ui/icon'
import { getOidcConfig, saveOidcConfig, testOidcConnection, type OidcConfig } from '../api/oidcSettings'
import { oidcRedirectUri } from '../utils/backend'

const PROVIDERS = [
  { id: 'google',    label: 'Google',    color: '#4285F4', emoji: '🔵', discoveryUrl: 'https://accounts.google.com/.well-known/openid-configuration' },
  { id: 'keycloak',  label: 'Keycloak',  color: '#d75e21', emoji: '🔑', discoveryUrl: '' },
  { id: 'authentik', label: 'Authentik', color: '#fd4b2d', emoji: '✳️', discoveryUrl: '' },
  { id: 'custom',    label: 'Custom',    color: 'var(--acc)', emoji: '⚙️', discoveryUrl: '' },
]

export default function OidcSettings() {
  const [cfg, setCfg] = useState<OidcConfig>({
    enabled: 0,
    provider_name: 'custom',
    client_id: '',
    client_secret: '',
    discovery_url: '',
    redirect_uri: oidcRedirectUri(),
    button_label: 'Se connecter avec SSO',
    allowed_emails: '',
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ success: boolean; issuer?: string; error?: string } | null>(null)
  const [saveOk, setSaveOk] = useState(false)
  const [showSecret, setShowSecret] = useState(false)
  const [uriCopied, setUriCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const addToast = useAppStore(s => s.addToast)

  useEffect(() => {
    getOidcConfig().then(c => {
      setCfg({ ...c, redirect_uri: oidcRedirectUri(c.redirect_uri) })
    }).catch(e => setError(errorMessage(e))).finally(() => setLoading(false))
  }, [])

  const selectProvider = (providerId: string) => {
    const p = PROVIDERS.find(x => x.id === providerId)
    setCfg(c => ({
      ...c,
      provider_name: providerId,
      discovery_url: p?.discoveryUrl || c.discovery_url,
      button_label: p ? `Se connecter avec ${p.label}` : c.button_label,
    }))
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      await saveOidcConfig(cfg)
      setSaveOk(true)
      setTimeout(() => setSaveOk(false), 2500)
    } catch (e) {
      addToast(`Configuration non sauvegardée : ${errorMessage(e)}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleTest = async () => {
    setTesting(true)
    setTestResult(null)
    const result = await testOidcConnection(cfg.discovery_url)
    setTestResult(result)
    setTesting(false)
  }

  const handleCopyUri = async () => {
    await navigator.clipboard.writeText(cfg.redirect_uri).catch(() => {})
    setUriCopied(true)
    setTimeout(() => setUriCopied(false), 2000)
  }

  const activeProvider = PROVIDERS.find(p => p.id === cfg.provider_name) || PROVIDERS[PROVIDERS.length - 1]

  if (loading) {
    return (
      <div className="p-6 flex items-center justify-center text-gray-500" style={{ minHeight: '100vh', backgroundColor: 'var(--bg)' }}>
        Chargement...
      </div>
    )
  }

  // Without the real settings, saving this form would overwrite them
  if (error) return <div className="p-6"><LoadError message={error} /></div>

  return (
    <div className="px-4 pt-5 pb-16 md:px-6 md:pt-8 space-y-6" style={{ backgroundColor: 'var(--bg)', minHeight: '100vh' }}>
      {/* Header */}
      <div>
        <div className="flex items-center gap-2 mb-1">
          <Key size={22} className="text-purple-400" />
          <h1 className="text-[22px] md:text-[26px] font-semibold flex items-center gap-2" style={{ margin: 0, color: 'var(--ink)' }}>SSO / OpenID Connect</h1>
        </div>
        <p className="text-sm text-gray-500">
          Configurez l'authentification SSO via OpenID Connect
        </p>
      </div>

      {/* Enable toggle */}
      <div
        className="rounded-xl p-4 flex items-center justify-between"
        style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}
      >
        <div>
          <p className="text-sm font-medium text-gray-200">Activer SSO / OIDC</p>
          <p className="text-xs text-gray-500 mt-0.5">Afficher le bouton SSO sur la page de connexion</p>
        </div>
        <button
          onClick={() => setCfg(c => ({ ...c, enabled: c.enabled ? 0 : 1 }))}
          className={`relative w-12 h-6 rounded-full transition-colors ${cfg.enabled ? 'bg-purple-600' : 'bg-gray-700'}`}
        >
          <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-paper transition-transform shadow ${cfg.enabled ? 'translate-x-6' : 'translate-x-0.5'}`} />
        </button>
      </div>

      {/* Provider selection */}
      <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
        <h2 className="text-sm font-semibold text-gray-300">Provider</h2>
        <div className="grid grid-cols-4 gap-2">
          {PROVIDERS.map(p => (
            <button
              key={p.id}
              onClick={() => selectProvider(p.id)}
              className={`flex flex-col items-center gap-1.5 py-3 px-2 rounded-xl text-xs font-medium transition-all ${
                cfg.provider_name === p.id
                  ? 'ring-2 text-white'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-white/5'
              }`}
              style={{
                backgroundColor: cfg.provider_name === p.id ? `${tint(p.color, '20')}` : undefined,
                border: cfg.provider_name === p.id ? `1px solid ${tint(p.color, '60')}` : '1px solid transparent',
                ...(cfg.provider_name === p.id ? { boxShadow: `0 0 0 2px ${tint(p.color, '40')}` } : {}),
              }}
            >
              <span className="text-xl">{p.emoji}</span>
              <span>{p.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Configuration */}
      <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
        <h2 className="text-sm font-semibold text-gray-300">Configuration</h2>

        <div>
          <label className="block text-xs text-gray-400 mb-1.5">Client ID *</label>
          <input
            type="text"
            value={cfg.client_id}
            onChange={e => setCfg(c => ({ ...c, client_id: e.target.value }))}
            placeholder="your-client-id"
            className="field w-full"
          />
        </div>

        <div>
          <label className="block text-xs text-gray-400 mb-1.5">Client Secret</label>
          <div className="relative">
            <input
              type={showSecret ? 'text' : 'password'}
              value={cfg.client_secret}
              onChange={e => setCfg(c => ({ ...c, client_secret: e.target.value }))}
              placeholder="••••••••••••"
              className="field w-full pr-10"
            />
            <button
              type="button"
              onClick={() => setShowSecret(v => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300"
            >
              {showSecret ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
        </div>

        <div>
          <label className="block text-xs text-gray-400 mb-1.5">Discovery URL (.well-known)</label>
          <input
            type="url"
            value={cfg.discovery_url}
            onChange={e => setCfg(c => ({ ...c, discovery_url: e.target.value }))}
            placeholder="https://accounts.google.com/.well-known/openid-configuration"
            className="field w-full"
          />
          {cfg.provider_name === 'keycloak' && (
            <p className="text-xs text-gray-500 mt-1">Exemple : https://keycloak.example.com/realms/myrealm/.well-known/openid-configuration</p>
          )}
        </div>

        <div>
          <label className="block text-xs text-gray-400 mb-1.5">Redirect URI (lecture seule)</label>
          <div className="relative">
            <input
              type="text"
              readOnly
              value={cfg.redirect_uri}
              className="field w-full pr-10 cursor-default"
            />
            <button
              type="button"
              onClick={handleCopyUri}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300"
            >
              {uriCopied ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
            </button>
          </div>
          <p className="text-xs text-gray-600 mt-1">À enregistrer dans votre provider OIDC</p>
        </div>

        <div>
          <label htmlFor="sso-allowed" className="block text-xs text-gray-400 mb-1.5">Adresses autorisées *</label>
          <textarea
            id="sso-allowed"
            rows={3}
            value={cfg.allowed_emails}
            onChange={e => setCfg(c => ({ ...c, allowed_emails: e.target.value }))}
            placeholder={'prenom@exemple.fr\n@exemple.fr'}
            className="field-area w-full"
          />
          <p className="text-xs text-gray-500 mt-1">
            Une par ligne ; « @exemple.fr » autorise tout le domaine. Les comptes sont créés en lecture seule.
          </p>
        </div>

        <div>
          <label className="block text-xs text-gray-400 mb-1.5">Label du bouton SSO</label>
          <input
            type="text"
            value={cfg.button_label}
            onChange={e => setCfg(c => ({ ...c, button_label: e.target.value }))}
            placeholder="Se connecter avec SSO"
            className="field w-full"
          />
        </div>
      </div>

      {/* Test result */}
      {testResult && (
        <div
          className={`rounded-xl p-4 flex items-start gap-2 text-sm ${testResult.success ? 'text-green-400' : 'text-red-400'}`}
          style={{
            backgroundColor: testResult.success ? 'color-mix(in srgb, var(--ok) 8%, transparent)' : 'color-mix(in srgb, var(--err) 8%, transparent)',
            border: `1px solid ${testResult.success ? 'color-mix(in srgb, var(--ok) 30%, transparent)' : 'color-mix(in srgb, var(--err) 30%, transparent)'}`,
          }}
        >
          {testResult.success ? <Check size={16} className="flex-shrink-0 mt-0.5" /> : <AlertCircle size={16} className="flex-shrink-0 mt-0.5" />}
          <div>
            {testResult.success
              ? <><span className="font-medium">Connexion réussie.</span> Émetteur : {testResult.issuer}</>
              : <><span className="font-medium">Erreur :</span> {testResult.error}</>
            }
          </div>
        </div>
      )}

      {/* Preview */}
      <div className="rounded-xl p-5 space-y-3" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
        <h2 className="text-sm font-semibold text-gray-300">Aperçu bouton SSO</h2>
        <div className="flex items-center gap-2 max-w-xs">
          <div className="flex-1 h-px bg-gray-800" />
          <span className="text-xs text-gray-600">ou</span>
          <div className="flex-1 h-px bg-gray-800" />
        </div>
        <button
          className="w-full max-w-xs flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium transition-colors"
          style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)', color: 'var(--ink)' }}
          disabled
        >
          <span>{activeProvider.emoji}</span>
          <ExternalLink size={14} />
          {cfg.button_label || 'Se connecter avec SSO'}
        </button>
      </div>

      {/* Actions */}
      <div className="flex gap-3">
        <button
          onClick={handleTest}
          disabled={testing || !cfg.discovery_url}
          className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-50"
          style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)', color: 'var(--ink)' }}
        >
          {testing ? <TestTube size={14} className="animate-pulse" /> : <TestTube size={14} />}
          Tester la connexion
        </button>
        <button
          onClick={handleSave}
          disabled={saving}
          className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white transition-colors disabled:opacity-50"
          style={{ backgroundColor: 'var(--acc)' }}
        >
          {saveOk ? <Check size={14} className="text-green-300" /> : <Save size={14} />}
          {saveOk ? 'Sauvegardé !' : saving ? 'Sauvegarde...' : 'Sauvegarder'}
        </button>
      </div>
    </div>
  )
}
