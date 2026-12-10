import { LoadError } from '../components/ui/LoadError'
import { errorMessage } from '../api/errors'
import { useState, useEffect } from 'react'
import { Bell, Plus, Trash2, PlayCircle, CheckCircle2, XCircle } from 'lucide-react'
import {
  listEventWebhooks, createEventWebhook, deleteEventWebhook, testEventWebhook, toggleEventWebhook,
} from '../api/eventWebhooks'
import type { EventWebhook } from '../api/eventWebhooks'
import { useAppStore } from '../store/appStore'

const ALL_EVENTS = [
  'vm.start', 'vm.stop', 'vm.shutdown', 'vm.reboot', 'vm.reset', 'vm.suspend', 'vm.resume',
  'vm.snapshot', 'vm.backup', 'vm.clone',
  'alert.fired', 'alert.resolved', 'migration.done', 'migration.error',
]

const TYPE_BADGE: Record<string, string> = {
  slack:   'bg-emerald-900/50 text-emerald-400',
  discord: 'bg-indigo-900/50 text-indigo-400',
  generic: 'bg-gray-900/50 text-gray-400',
}

function maskUrl(url: string): string {
  try {
    const u = new URL(url)
    return `${u.protocol}//${u.host}/***`
  } catch {
    return url.slice(0, 30) + '…'
  }
}

// ── Form ─────────────────────────────────────────────────────────────────────

interface FormState {
  name: string
  url: string
  webhook_type: string
  events: string[]
}

const EMPTY_FORM: FormState = { name: '', url: '', webhook_type: 'generic', events: [] }

// ── Page ─────────────────────────────────────────────────────────────────────

export default function EventWebhooks() {
  const addToast = useAppStore(s => s.addToast)
  const [webhooks, setWebhooks] = useState<EventWebhook[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading]   = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm]         = useState<FormState>(EMPTY_FORM)
  const [saving, setSaving]     = useState(false)
  const [testingId, setTestingId] = useState<string | null>(null)

  const load = async () => {
    setLoading(true)
    try {
      setWebhooks(await listEventWebhooks())
      setError(null)
    } catch (e) {
      setWebhooks([])
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const handleCreate = async () => {
    if (!form.name || !form.url) return
    setSaving(true)
    try {
      await createEventWebhook({ ...form, enabled: true })
      setForm(EMPTY_FORM)
      setShowForm(false)
      addToast('Webhook créé', 'success')
      load()
    } catch (e) {
      addToast(`Webhook non créé : ${errorMessage(e)}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteEventWebhook(id)
      setWebhooks(w => w.filter(x => x.id !== id))
      addToast('Webhook supprimé', 'success')
    } catch (e) {
      addToast(`Webhook non supprimé : ${errorMessage(e)}`, 'error')
    }
  }

  const handleTest = async (id: string) => {
    setTestingId(id)
    try {
      await testEventWebhook(id)
      addToast('Événement test envoyé', 'success')
    } catch (e) {
      addToast(`Test non envoyé : ${errorMessage(e)}`, 'error')
    } finally {
      setTestingId(null)
    }
  }

  const handleToggle = async (id: string, enabled: boolean) => {
    try {
      await toggleEventWebhook(id, !enabled)
      setWebhooks(w => w.map(x => x.id === id ? { ...x, enabled: !enabled } : x))
    } catch (e) {
      addToast(`Webhook non modifié : ${errorMessage(e)}`, 'error')
    }
  }

  const toggleEvent = (ev: string) =>
    setForm(f => ({
      ...f,
      events: f.events.includes(ev) ? f.events.filter(e => e !== ev) : [...f.events, ev],
    }))

  const inputCls = "w-full bg-[#16162a] border border-[#2a2a4a] rounded-lg px-3 py-2 text-sm text-gray-100 focus:outline-none focus:border-harmony-500"

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4" style={{ borderBottom: '1px solid #2a2a4a' }}>
        <div className="flex items-center gap-3">
          <Bell size={20} className="text-harmony-400" />
          <h1 className="text-lg font-semibold text-white">Webhooks Événements</h1>
        </div>
        <button
          onClick={() => setShowForm(v => !v)}
          className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white bg-harmony-500 hover:bg-harmony-600 transition-colors"
        >
          <Plus size={16} />
          Nouveau webhook
        </button>
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-6">
        <LoadError message={error} />
        {/* Formulaire création */}
        {showForm && (
          <div className="card space-y-4">
            <h2 className="text-sm font-semibold text-white">Nouveau webhook</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-gray-500 mb-1">Nom</label>
                <input className={inputCls} value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="Mon webhook" />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Type</label>
                <select
                  className={inputCls}
                  value={form.webhook_type}
                  onChange={e => setForm(f => ({ ...f, webhook_type: e.target.value }))}
                >
                  <option value="generic">Generic</option>
                  <option value="slack">Slack</option>
                  <option value="discord">Discord</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs text-gray-500 mb-1">URL</label>
                <input className={inputCls} value={form.url} onChange={e => setForm(f => ({ ...f, url: e.target.value }))} placeholder="https://…" />
              </div>
            </div>

            <div>
              <label className="block text-xs text-gray-500 mb-2">Événements</label>
              <p className="text-xs text-gray-600 mb-2">Les événements vm.* partent dès que Proxmox accepte l'action.</p>
              <div className="flex flex-wrap gap-2">
                {ALL_EVENTS.map(ev => (
                  <label key={ev} className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.events.includes(ev)}
                      onChange={() => toggleEvent(ev)}
                      className="accent-harmony-500"
                    />
                    <span className="text-xs text-gray-300 font-mono">{ev}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => { setShowForm(false); setForm(EMPTY_FORM) }}
                className="px-4 py-2 rounded-lg text-sm text-gray-400 border border-[#2a2a4a] hover:text-gray-200 transition-colors"
              >
                Annuler
              </button>
              <button
                onClick={handleCreate}
                disabled={saving || !form.name || !form.url || !form.events.length}
                className="px-4 py-2 rounded-lg text-sm font-medium text-white bg-harmony-500 hover:bg-harmony-600 transition-colors disabled:opacity-50"
              >
                {saving ? 'Création…' : 'Créer'}
              </button>
            </div>
          </div>
        )}

        {/* Liste */}
        {loading ? (
          <div className="animate-pulse space-y-3">
            {[1,2,3].map(i => <div key={i} className="card h-20" style={{ backgroundColor: '#1a1a2e' }} />)}
          </div>
        ) : error ? null : webhooks.length === 0 ? (
          <p className="text-center text-gray-500 py-10">Aucun webhook configuré</p>
        ) : (
          <div className="space-y-3">
            {webhooks.map(wh => (
              <div key={wh.id} className="card flex items-start gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-3 mb-1">
                    <span className="font-medium text-white">{wh.name}</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full ${TYPE_BADGE[wh.webhook_type] ?? TYPE_BADGE.generic}`}>
                      {wh.webhook_type}
                    </span>
                    {wh.enabled ? (
                      <span className="flex items-center gap-1 text-xs text-emerald-400"><CheckCircle2 size={12} />actif</span>
                    ) : (
                      <span className="flex items-center gap-1 text-xs text-gray-500"><XCircle size={12} />inactif</span>
                    )}
                  </div>
                  <p className="text-xs text-gray-500 font-mono truncate">{maskUrl(wh.url)}</p>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {wh.events.map(ev => (
                      <span key={ev} className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#1a1a2e] text-gray-400">
                        {ev}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  {/* Toggle */}
                  <button
                    onClick={() => handleToggle(wh.id, wh.enabled)}
                    title={wh.enabled ? 'Désactiver' : 'Activer'}
                    className={`p-1.5 rounded transition-colors ${wh.enabled ? 'text-emerald-400 hover:text-emerald-300' : 'text-gray-600 hover:text-gray-400'}`}
                  >
                    {wh.enabled ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
                  </button>
                  {/* Test */}
                  <button
                    onClick={() => handleTest(wh.id)}
                    disabled={testingId === wh.id}
                    title="Tester"
                    className="p-1.5 rounded text-gray-500 hover:text-harmony-400 transition-colors disabled:opacity-50"
                  >
                    <PlayCircle size={15} className={testingId === wh.id ? 'animate-spin' : ''} />
                  </button>
                  {/* Supprimer */}
                  <button
                    onClick={() => handleDelete(wh.id)}
                    title="Supprimer"
                    className="p-1.5 rounded text-gray-600 hover:text-red-400 transition-colors"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
