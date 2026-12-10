import { useState } from 'react'
import { CheckCircle, Copy, Key, Plus, Trash2 } from 'lucide-react'
import api from '../api/client'
import { errorMessage } from '../api/errors'
import { Header } from '../components/layout/Header'
import { LoadError } from '../components/ui/LoadError'
import { useFetch } from '../hooks/useFetch'
import { useAppStore } from '../store/appStore'

interface ApiKey {
  id: string
  name: string
  role: 'admin' | 'viewer'
  created_at: string
  created_by: string | null
  expires_at: string | null
  last_used: string | null
  active: boolean
}

const FIELD = 'block mt-1 px-3 py-2 rounded-lg text-sm text-gray-200 outline-none'
const FIELD_STYLE = { backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }
const ROLES = { viewer: 'Lecture seule', admin: 'Tous les droits' }
const NEW_KEY = { name: '', role: 'viewer', days: '90' }
const date = (iso: string) => new Date(iso).toLocaleDateString('fr-FR')

export default function ApiKeys() {
  const { data, error, loading, reload } = useFetch<{ api_keys: ApiKey[] }>('/auth/api-keys')
  const addToast = useAppStore(s => s.addToast)
  const [form, setForm] = useState<typeof NEW_KEY | null>(null)
  const [saving, setSaving] = useState(false)
  const [secret, setSecret] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form) return
    setSaving(true)
    try {
      const { data: key } = await api.post<{ key_secret: string }>('/auth/api-keys', {
        name: form.name, role: form.role, days: form.days ? Number(form.days) : null,
      })
      setSecret(key.key_secret)
      setCopied(false)
      setForm(null)
      reload()
    } catch (err) {
      addToast(`Clé non créée : ${errorMessage(err)}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const revoke = async (key: ApiKey) => {
    if (!confirm(`Révoquer la clé « ${key.name} » ? Ce qui l'utilise cessera de marcher.`)) return
    try {
      await api.delete(`/auth/api-keys/${key.id}`)
      addToast('Clé révoquée', 'success')
    } catch (e) {
      addToast(`Clé non révoquée, elle reste utilisable : ${errorMessage(e)}`, 'error')
    }
    reload()
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(secret!)
      setCopied(true)
    } catch {
      addToast('Copie impossible, sélectionnez la clé à la main', 'error')
    }
  }

  return (
    <div className="flex flex-col h-full">
      <Header title="Clés d'API" subtitle="Pour que vos scripts utilisent Harmony" onRefresh={reload} loading={loading} />
      <div className="flex-1 overflow-auto p-6 space-y-4 max-w-3xl">
        <LoadError message={error} />

        {secret && (
          <div className="rounded-xl p-4 space-y-3" style={{ backgroundColor: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.3)' }}>
            <p className="text-sm font-semibold text-emerald-400">Clé créée : copiez-la maintenant, elle ne sera plus affichée</p>
            <div className="flex items-center gap-2 rounded-lg p-3" style={FIELD_STYLE}>
              <code className="text-xs font-mono text-emerald-300 flex-1 break-all">{secret}</code>
              <button onClick={copy} className="flex items-center gap-1 text-xs text-emerald-400">
                {copied ? <CheckCircle size={12} /> : <Copy size={12} />} {copied ? 'Copié' : 'Copier'}
              </button>
            </div>
            <p className="text-xs text-gray-400">À envoyer dans l'en-tête <code>Authorization: Bearer {'<clé>'}</code></p>
            <button onClick={() => setSecret(null)} className="text-xs text-gray-500 hover:text-gray-300">Fermer</button>
          </div>
        )}

        {form ? (
          <form onSubmit={create} className="card flex flex-wrap items-end gap-3">
            <label className="text-xs text-gray-400">Droits
              <select value={form.role} onChange={e => setForm({ ...form, role: e.target.value })} className={FIELD} style={FIELD_STYLE}>
                {Object.entries(ROLES).map(([role, label]) => <option key={role} value={role}>{label}</option>)}
              </select>
            </label>
            <label className="text-xs text-gray-400">Expire
              <select value={form.days} onChange={e => setForm({ ...form, days: e.target.value })} className={FIELD} style={FIELD_STYLE}>
                <option value="30">dans 30 jours</option>
                <option value="90">dans 90 jours</option>
                <option value="365">dans un an</option>
                <option value="">jamais</option>
              </select>
            </label>
            <label className="text-xs text-gray-400">Nom
              <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="sauvegarde-nuit" className={FIELD} style={FIELD_STYLE} />
            </label>
            <button type="submit" disabled={saving || !form.name.trim()} className="btn-primary text-sm disabled:opacity-40">Créer</button>
            <button type="button" onClick={() => setForm(null)} className="text-sm text-gray-400 hover:text-white py-2">Annuler</button>
          </form>
        ) : (
          <button onClick={() => setForm(NEW_KEY)} className="btn-primary flex items-center gap-2 text-sm"><Plus size={14} /> Créer une clé</button>
        )}

        {data?.api_keys.length === 0 && <p className="text-sm text-gray-500">Aucune clé</p>}
        {data?.api_keys.map(k => (
          <div key={k.id} className="card flex items-center gap-4">
            <Key size={14} className="text-harmony-400 flex-shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-sm text-gray-200 font-medium break-all">
                {k.name} <span className="text-xs text-gray-500">{ROLES[k.role]}</span>
                {!k.active && <span className="text-xs text-red-400"> · inactive</span>}
              </p>
              <p className="text-xs text-gray-500">
                {[
                  `Créée le ${date(k.created_at)} par ${k.created_by ?? 'un compte supprimé'}`,
                  k.expires_at ? `expire le ${date(k.expires_at)}` : "n'expire jamais",
                  k.last_used ? `utilisée le ${date(k.last_used)}` : 'jamais utilisée',
                ].join(' · ')}
              </p>
            </div>
            <button title="Révoquer" onClick={() => revoke(k)} className="text-red-500 hover:text-red-400"><Trash2 size={14} /></button>
          </div>
        ))}
      </div>
    </div>
  )
}
