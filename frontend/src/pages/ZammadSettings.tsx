import { useState, useEffect } from 'react'
import { MessageSquare, Save, CheckCircle, XCircle, Loader2, ExternalLink } from '../components/ui/icon'
import { useAppStore } from '../store/appStore'
import {
  getZammadConfig, saveZammadConfig, testZammad, listTickets,
} from '../api/zammad'
import type { ZammadConfig, ZammadTicket } from '../api/zammad'
import clsx from 'clsx'
import { errorMessage } from '../api/errors'
import { LoadError } from '../components/ui/LoadError'

const TICKET_STATE_COLORS: Record<string, string> = {
  open: 'text-red-300 bg-red-900/30',
  pending: 'text-orange-300 bg-orange-900/30',
  closed: 'text-emerald-300 bg-emerald-900/30',
  'pending reminder': 'text-yellow-300 bg-yellow-900/30',
}

export default function ZammadSettings() {
  const addToast = useAppStore(s => s.addToast)
  const [config, setConfig] = useState<ZammadConfig>({
    url: '', group_name: 'Users', customer_email: 'harmony@local',
    enabled: false, auto_alert: true, auto_maintenance: true,
  })
  const [token, setToken] = useState('')
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null)
  const [tickets, setTickets] = useState<ZammadTicket[]>([])
  const [ticketsLoading, setTicketsLoading] = useState(false)
  const [ticketsError, setTicketsError] = useState<string | null>(null)

  useEffect(() => {
    getZammadConfig().then(setConfig).catch(() => addToast('Impossible de charger la configuration', 'error'))
    loadTickets()
  }, [])

  const loadTickets = async () => {
    setTicketsLoading(true)
    try {
      const t = await listTickets()
      setTickets(t)
      setTicketsError(null)
    } catch (e) {
      setTickets([])
      setTicketsError(errorMessage(e))
    } finally {
      setTicketsLoading(false)
    }
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      await saveZammadConfig({ ...config, token: token || '***' })
      addToast('Configuration Zammad sauvegardée', 'success')
    } catch {
      addToast('Erreur lors de la sauvegarde', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleTest = async () => {
    setTesting(true)
    setTestResult(null)
    try {
      const result = await testZammad()
      setTestResult(result)
    } finally {
      setTesting(false)
    }
  }

  const inputCls = 'field w-full'

  return (
    <div className="px-4 pt-5 pb-16 md:px-6 md:pt-8 flex flex-col h-full bg-[var(--bg)]">
      <div className="flex-shrink-0 px-6 py-5 flex items-center gap-3" style={{ borderBottom: '1px solid var(--line)' }}>
        <MessageSquare size={20} className="text-blue-400" />
        <h1 className="text-[22px] md:text-[26px] font-semibold flex items-center gap-2" style={{ margin: 0, color: 'var(--ink)' }}>Intégration Zammad</h1>
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-6">
        {/* Connexion */}
        <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Connexion Zammad</h2>
            <label className="flex items-center gap-2 cursor-pointer">
              <span className="text-xs text-gray-400">Activé</span>
              <div
                onClick={() => setConfig(p => ({ ...p, enabled: !p.enabled }))}
                className={clsx('w-9 h-5 rounded-full transition-colors cursor-pointer relative', config.enabled ? 'bg-harmony-500' : 'bg-gray-700')}
              >
                <span className={clsx('absolute top-0.5 w-4 h-4 rounded-full bg-paper transition-all', config.enabled ? 'left-4' : 'left-0.5')} />
              </div>
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="text-xs text-gray-400 block mb-1">URL Zammad</label>
              <input className={inputCls} value={config.url} onChange={e => setConfig(p => ({ ...p, url: e.target.value }))} placeholder="https://helpdesk.example.com" />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs text-gray-400 block mb-1">Token API</label>
              <input type="password" className={inputCls} value={token} onChange={e => setToken(e.target.value)} placeholder="Nouveau token (laisser vide pour garder l'actuel)" />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button onClick={handleTest} disabled={testing || !config.url} className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-blue-400 hover:bg-blue-900/20 transition-colors disabled:opacity-50" style={{ border: '1px solid color-mix(in srgb, var(--acc) 20%, transparent)' }}>
              {testing ? <Loader2 size={14} className="animate-spin" /> : <MessageSquare size={14} />}
              Tester la connexion
            </button>
            {testResult && (
              <span className={clsx('flex items-center gap-1.5 text-xs', testResult.success ? 'text-emerald-400' : 'text-red-400')}>
                {testResult.success ? <CheckCircle size={13} /> : <XCircle size={13} />}
                {testResult.message}
              </span>
            )}
          </div>
        </div>

        {/* Automatisations */}
        <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: 'var(--surf)', border: '1px solid var(--line)' }}>
          <h2 className="text-sm font-semibold text-white">Automatisations</h2>
          <div className="space-y-3">
            {([
              { key: 'auto_alert' as const, label: 'Créer ticket sur alerte', desc: 'Ouvre automatiquement un ticket Zammad lorsqu\'une alerte est déclenchée' },
              { key: 'auto_maintenance' as const, label: 'Créer ticket sur maintenance', desc: 'Ouvre un ticket lors du démarrage d\'une session maintenance' },
            ] as Array<{ key: 'auto_alert' | 'auto_maintenance'; label: string; desc: string }>).map(({ key, label, desc }) => (
              <div key={key} className="flex items-start gap-3">
                <div
                  onClick={() => setConfig(p => ({ ...p, [key]: !p[key] }))}
                  className={clsx('w-9 h-5 rounded-full transition-colors cursor-pointer relative flex-shrink-0 mt-0.5',
                    config[key] ? 'bg-harmony-500' : 'bg-gray-700')}
                >
                  <span className={clsx('absolute top-0.5 w-4 h-4 rounded-full bg-paper transition-all', config[key] ? 'left-4' : 'left-0.5')} />
                </div>
                <div>
                  <p className="text-sm text-gray-200">{label}</p>
                  <p className="text-xs text-gray-500">{desc}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div>
              <label className="text-xs text-gray-400 block mb-1">Groupe Zammad</label>
              <input className={inputCls} value={config.group_name} onChange={e => setConfig(p => ({ ...p, group_name: e.target.value }))} placeholder="Users" />
            </div>
            <div>
              <label className="text-xs text-gray-400 block mb-1">Email client par défaut</label>
              <input className={inputCls} value={config.customer_email} onChange={e => setConfig(p => ({ ...p, customer_email: e.target.value }))} placeholder="harmony@local" />
            </div>
          </div>
        </div>

        {/* Sauvegarder */}
        <div className="flex justify-end">
          <button onClick={handleSave} disabled={saving} className="btn bp">
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            Sauvegarder
          </button>
        </div>

        {/* Tickets ouverts */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Tickets ouverts (tag: harmony)</h2>
            <button onClick={loadTickets} className="text-xs text-gray-500 hover:text-gray-300 transition-colors">Actualiser</button>
          </div>
          {ticketsLoading ? (
            <div className="flex items-center justify-center py-8 gap-2 text-gray-500">
              <Loader2 size={16} className="animate-spin" />
            </div>
          ) : ticketsError ? (
            <LoadError message={ticketsError} />
          ) : tickets.length === 0 ? (
            <p className="text-sm text-gray-600 text-center py-8">Aucun ticket ouvert</p>
          ) : (
            <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--line)' }}>
              <table className="w-full text-xs">
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg)', borderBottom: '1px solid var(--line)' }}>
                    {['#', 'Titre', 'Statut', 'Créé le', ''].map(h => (
                      <th key={h} className="text-left px-4 py-2 text-gray-500">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tickets.map(t => (
                    <tr key={t.id} className="hover:bg-white/5" style={{ borderBottom: '1px solid color-mix(in srgb, var(--line) 30%, transparent)' }}>
                      <td className="px-4 py-2 text-gray-500 font-mono">#{t.number}</td>
                      <td className="px-4 py-2 text-gray-200">{t.title}</td>
                      <td className="px-4 py-2">
                        <span className={clsx('px-1.5 py-0.5 rounded-full text-[10px]', TICKET_STATE_COLORS[t.state] ?? 'text-gray-400 bg-gray-800/60')}>
                          {t.state}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-gray-400">{t.created_at ? new Date(t.created_at).toLocaleDateString('fr-FR') : ''}</td>
                      <td className="px-4 py-2">
                        {t.url && t.url !== '#' && (
                          <a href={t.url} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:text-blue-300 transition-colors">
                            <ExternalLink size={12} />
                          </a>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
