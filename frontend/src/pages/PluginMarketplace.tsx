import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useState, useEffect } from 'react'
import type { LucideIcon } from 'lucide-react'
import {
  Ticket, Shield, Radio, Terminal, Users, FileText,
  Layers, Cpu, Network, MapPin, RefreshCw, Settings,
  AlertTriangle, Eye, EyeOff, X, CheckCircle
} from 'lucide-react'
import { useAppStore } from '../store/appStore'
import {
  listPlugins, enablePlugin, disablePlugin,
  getPluginSettings, savePluginSettings
} from '../api/plugins'
import type { Plugin, PluginSettingsField } from '../api/plugins'

// ── Couleurs par catégorie ────────────────────────────────────────────────────
const CATEGORY_COLORS: Record<string, string> = {
  integrations: 'bg-blue-900/30 text-blue-300 border-blue-800/50',
  networking:   'bg-cyan-900/30 text-cyan-300 border-cyan-800/50',
  automation:   'bg-orange-900/30 text-orange-300 border-orange-800/50',
  auth:         'bg-sky-900/30 text-sky-300 border-sky-800/50',
  reporting:    'bg-green-900/30 text-green-300 border-green-800/50',
  containers:   'bg-indigo-900/30 text-indigo-300 border-indigo-800/50',
  hardware:     'bg-purple-900/30 text-purple-300 border-purple-800/50',
}
const CATEGORY_LABELS: Record<string, string> = {
  integrations: 'Intégrations',
  networking:   'Réseau',
  automation:   'Automatisation',
  auth:         'Authentification',
  reporting:    'Rapports',
  containers:   'Containers',
  hardware:     'Hardware',
}

// ── Icônes par nom ────────────────────────────────────────────────────────────
const ICON_MAP: Record<string, LucideIcon> = {
  ticket:    Ticket,
  shield:    Shield,
  radio:     Radio,
  terminal:  Terminal,
  users:     Users,
  'file-text': FileText,
  layers:    Layers,
  cpu:       Cpu,
  network:   Network,
  'map-pin': MapPin,
}

// ── Toggle Switch ─────────────────────────────────────────────────────────────
function ToggleSwitch({ checked, disabled, onChange, title }: { checked: boolean; disabled?: boolean; onChange: () => void; title?: string }) {
  return (
    <button
      onClick={onChange}
      disabled={disabled}
      title={title}
      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors focus:outline-none ${
        disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
      } ${checked ? 'bg-harmony-500' : 'bg-gray-700'}`}
    >
      <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-4.5' : 'translate-x-1'}`} style={{ transform: checked ? 'translateX(18px)' : 'translateX(2px)' }} />
    </button>
  )
}

// ── Modal settings ────────────────────────────────────────────────────────────
interface SettingsModalProps {
  plugin: Plugin
  onClose: () => void
  onSaved: () => void
}

function SettingsModal({ plugin, onClose, onSaved }: SettingsModalProps) {
  const addToast = useAppStore(s => s.addToast)
  const [values, setValues] = useState<Record<string, unknown>>({})
  const [revealed, setRevealed] = useState<Record<string, boolean>>({})
  const [saving, setSaving] = useState(false)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    getPluginSettings(plugin.id).then(s => {
      // Pré-remplir avec les defaults du schema
      const merged: Record<string, unknown> = {}
      for (const field of plugin.settings_schema) {
        merged[field.key] = s[field.key] ?? field.default ?? (field.type === 'boolean' ? false : field.type === 'number' ? 0 : '')
      }
      setValues(merged)
      setLoaded(true)
    }).catch(e => addToast(`Réglages illisibles : ${errorMessage(e)}`, 'error'))
  }, [plugin.id, plugin.settings_schema])

  const handleSave = async () => {
    setSaving(true)
    try {
      await savePluginSettings(plugin.id, values)
      addToast('Settings sauvegardés', 'success')
      onSaved()
      onClose()
    } catch {
      addToast('Erreur lors de la sauvegarde', 'error')
    } finally {
      setSaving(false)
    }
  }

  const renderField = (field: PluginSettingsField) => {
    const val = values[field.key]
    if (field.type === 'boolean') {
      return (
        <div key={field.key} className="flex items-center justify-between">
          <label className="text-sm text-gray-300">{field.label}</label>
          <ToggleSwitch
            checked={Boolean(val)}
            onChange={() => setValues(v => ({ ...v, [field.key]: !v[field.key] }))}
          />
        </div>
      )
    }
    if (field.type === 'secret') {
      const show = revealed[field.key]
      return (
        <div key={field.key} className="space-y-1">
          <label className="text-sm text-gray-400">{field.label}{field.required && <span className="text-red-400 ml-1">*</span>}</label>
          <div className="relative">
            <input
              type={show ? 'text' : 'password'}
              value={String(val ?? '')}
              onChange={e => setValues(v => ({ ...v, [field.key]: e.target.value }))}
              placeholder={field.placeholder || ''}
              className="w-full bg-[#0d0d18] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-white pr-10 focus:outline-none focus:border-harmony-500"
            />
            <button
              type="button"
              onClick={() => setRevealed(r => ({ ...r, [field.key]: !r[field.key] }))}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300"
            >
              {show ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
        </div>
      )
    }
    if (field.type === 'number') {
      return (
        <div key={field.key} className="space-y-1">
          <label className="text-sm text-gray-400">{field.label}</label>
          <input
            type="number"
            value={Number(val ?? 0)}
            onChange={e => setValues(v => ({ ...v, [field.key]: Number(e.target.value) }))}
            className="w-full bg-[#0d0d18] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-harmony-500"
          />
        </div>
      )
    }
    // string
    return (
      <div key={field.key} className="space-y-1">
        <label className="text-sm text-gray-400">{field.label}{field.required && <span className="text-red-400 ml-1">*</span>}</label>
        <input
          type="text"
          value={String(val ?? '')}
          onChange={e => setValues(v => ({ ...v, [field.key]: e.target.value }))}
          placeholder={field.placeholder || ''}
          className="w-full bg-[#0d0d18] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-harmony-500"
        />
      </div>
    )
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
      <div className="card w-full max-w-md space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Settings size={16} className="text-harmony-400" />
            Configurer {plugin.name}
          </h2>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-200 transition-colors">
            <X size={16} />
          </button>
        </div>

        {plugin.settings_schema.length === 0 ? (
          <p className="text-sm text-gray-400">Ce plugin n'a pas de paramètres configurables.</p>
        ) : (
          <div className="space-y-4">
            {plugin.settings_schema.map(renderField)}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button onClick={onClose} className="px-4 py-2 rounded-lg text-sm text-gray-400 border border-[#2a2a4a] hover:bg-white/5 transition-colors">
            Annuler
          </button>
          <button onClick={handleSave} disabled={saving || !loaded} className="px-4 py-2 rounded-lg text-sm font-medium text-white bg-harmony-500 hover:bg-harmony-600 transition-colors disabled:opacity-50">
            {saving ? 'Sauvegarde…' : 'Sauvegarder'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Page principale ───────────────────────────────────────────────────────────
export default function PluginMarketplace() {
  const addToast = useAppStore(s => s.addToast)
  const [plugins, setPlugins] = useState<Plugin[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [toggling, setToggling] = useState<string | null>(null)
  const [settingsModal, setSettingsModal] = useState<Plugin | null>(null)
  const [activeCategory, setActiveCategory] = useState<string>('all')

  const fetchPlugins = () => {
    setLoading(true)
    listPlugins()
      .then(p => { setPlugins(p); setError(null) })
      .catch(e => { setPlugins([]); setError(errorMessage(e)) })
      .finally(() => setLoading(false))
  }

  useEffect(() => { fetchPlugins() }, [])

  const handleToggle = async (plugin: Plugin) => {
    if (!plugin.available && !plugin.enabled) return
    setToggling(plugin.id)
    try {
      if (plugin.enabled) {
        await disablePlugin(plugin.id)
        setPlugins(prev => prev.map(p => p.id === plugin.id ? { ...p, enabled: false } : p))
        addToast(`${plugin.name} désactivé`, 'info')
      } else {
        await enablePlugin(plugin.id)
        setPlugins(prev => prev.map(p => p.id === plugin.id ? { ...p, enabled: true } : p))
        addToast(`${plugin.name} activé`, 'success')
      }
    } catch {
      addToast(`Erreur lors du changement d'état de ${plugin.name}`, 'error')
    } finally {
      setToggling(null)
    }
  }

  // Catégories présentes
  const categories = Array.from(new Set(plugins.map(p => p.category))).sort()
  const filtered = activeCategory === 'all' ? plugins : plugins.filter(p => p.category === activeCategory)
  const enabledCount = plugins.filter(p => p.enabled).length

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Plugin Marketplace</h1>
          <p className="text-sm text-gray-400 mt-1">
            {plugins.length} plugins installés · {enabledCount} actifs
          </p>
        </div>
        <button
          onClick={fetchPlugins}
          className="p-2 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-white/5 transition-colors"
          title="Rafraîchir"
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      <LoadError message={error} />

      {/* Filtres catégories */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setActiveCategory('all')}
          className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
            activeCategory === 'all'
              ? 'bg-harmony-500/20 text-harmony-300 border-harmony-500/50'
              : 'bg-transparent text-gray-400 border-[#2a2a4a] hover:border-gray-500'
          }`}
        >
          Tous
        </button>
        {categories.map(cat => (
          <button
            key={cat}
            onClick={() => setActiveCategory(cat)}
            className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
              activeCategory === cat
                ? 'bg-harmony-500/20 text-harmony-300 border-harmony-500/50'
                : 'bg-transparent text-gray-400 border-[#2a2a4a] hover:border-gray-500'
            }`}
          >
            {CATEGORY_LABELS[cat] || cat}
          </button>
        ))}
      </div>

      {/* Grille de cards */}
      {loading && plugins.length === 0 ? (
        <div className="text-center text-gray-500 py-12">Chargement…</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map(plugin => {
            const Icon = ICON_MAP[plugin.icon] ?? Settings
            const catColor = CATEGORY_COLORS[plugin.category] || 'bg-gray-800/30 text-gray-300 border-gray-700/50'
            const catLabel = CATEGORY_LABELS[plugin.category] || plugin.category
            const toggleDisabled = !plugin.available && !plugin.enabled
            const toggleTitle = toggleDisabled
              ? `Dépendances manquantes : ${plugin.missing_deps.join(', ')}`
              : plugin.enabled ? 'Désactiver le plugin' : 'Activer le plugin'

            return (
              <div key={plugin.id} className={`card flex flex-col gap-3 ${plugin.enabled ? 'border border-harmony-500/30' : ''}`}>
                {/* En-tête */}
                <div className="flex items-start gap-3">
                  <div
                    className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0"
                    style={{ backgroundColor: `${plugin.color}20`, border: `1px solid ${plugin.color}40` }}
                  >
                    <Icon size={20} style={{ color: plugin.color }} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-white text-sm truncate">{plugin.name}</span>
                      <ToggleSwitch
                        checked={plugin.enabled}
                        disabled={toggleDisabled || toggling === plugin.id}
                        onChange={() => handleToggle(plugin)}
                        title={toggleTitle}
                      />
                    </div>
                    <p className="text-xs text-gray-400 mt-1 leading-relaxed line-clamp-2">{plugin.description}</p>
                  </div>
                </div>

                {/* Meta */}
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`text-xs px-2 py-0.5 rounded-full border ${catColor}`}>{catLabel}</span>
                  <span className="text-xs text-gray-600">v{plugin.version}</span>
                  {plugin.enabled && (
                    <span className="text-xs text-emerald-400 flex items-center gap-1">
                      <CheckCircle size={10} />Actif
                    </span>
                  )}
                </div>

                {/* Hooks */}
                {plugin.hooks.length > 0 && (
                  <div className="text-xs text-gray-500">
                    Hooks : {plugin.hooks.join(', ')}
                  </div>
                )}

                {/* Warning dépendances */}
                {!plugin.available && (
                  <div className="flex items-center gap-1.5 text-xs text-amber-400 bg-amber-900/20 rounded-lg px-2 py-1.5">
                    <AlertTriangle size={12} />
                    <span>Manquant : {plugin.missing_deps.join(', ')}</span>
                  </div>
                )}

                {/* Boutons */}
                <div className="flex gap-2 mt-auto pt-1">
                  {plugin.settings_schema.length > 0 && (
                    <button
                      onClick={() => setSettingsModal(plugin)}
                      className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-gray-300 border border-[#2a2a4a] hover:bg-white/5 transition-colors"
                    >
                      <Settings size={12} />
                      Configurer
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Modal settings */}
      {settingsModal && (
        <SettingsModal
          plugin={settingsModal}
          onClose={() => setSettingsModal(null)}
          onSaved={() => fetchPlugins()}
        />
      )}
    </div>
  )
}
