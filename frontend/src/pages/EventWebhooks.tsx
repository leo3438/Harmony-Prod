import { useState, useEffect } from 'react'
import { Bell, Plus, Trash2, PlayCircle, CheckCircle2, XCircle } from 'lucide-react'
import {
  listEventWebhooks, createEventWebhook, deleteEventWebhook, testEventWebhook, toggleEventWebhook,
} from '../api/eventWebhooks'
import type { EventWebhook } from '../api/eventWebhooks'
import { useAppStore } from '../store/appStore'

// ── Demo data ────────────────────────────────────────────────────────────────

const DEMO_WEBHOOKS: EventWebhook[] = [
  {
    id: 'wh-1',
    name: 'Slack Ops',
    url: 'https://hooks.slack.com/services/T00000000/B00000000/XXXXXXXXXXXX',
    events: ['vm.start', 'vm.stop', 'alert.fired'],
    webhook_type: 'slack',
    enabled: true,
    created_at: '2025-01-15T10:00:00Z',
  },
  {
    id: 'wh-2',
    name: 'Discord Monitoring',
    url: 'https://discord.com/api/webhooks/000000/XXXXXXXXXX',
    events: ['vm.snapshot', 'vm.backup', 'migration.done'],
    webhook_type: 'discord',
    enabled: true,
    created_at: '2025-02-20T14:30:00Z',
  },
  {
    id: 'wh-3',
    name: 'Webhook générique',
    url: 'https://my-app.example.com/hooks/proxmox',
    events: ['vm.start', 'vm.stop', 'vm.reboot', 'vm.clone'],
    webhook_type: 'generic',
    enabled: false,
    created_at: '2025-03-01T08:00:00Z',
  },
]

const ALL_EVENTS = [
  'vm.start', 'vm.stop', 'vm.reboot', 'vm.snapshot',
  'vm.backup', 'vm.clone', 'alert.fired', 'migration.done',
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
  const [webhooks, setWebhooks] = useState<EventWebhook[]>(DEMO_WEBHOOKS)
  const [loading, setLoading]   = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm]         = useState<FormState>(EMPTY_FORM)
  const [saving, setSaving]     = useState(false)
  const [testingId, setTestingId] = useState<string | null>(null)

  useEffect(() => {
    setLoading(true)
    listEventWebhooks()
      .then(setWebhooks)
      .catch(() => setWebhooks(DEMO_WEBHOOKS))
      .finally(() => setLoading(false))
  }, [])

  const handleCreate = async () => {
    if (!form.name || !form.url) return
    setSaving(true)
    try {
      const wh = await createEventWebhook({ ...form, enabled: true })
      setWebhooks(w => [wh, ...w])
      setForm(EMPTY_FORM)
      setShowForm(false)
      addToast('Webhook créé', 'success')
    } catch {
      // demo fallback
      const demo: EventWebhook = {
        id: `wh-${Date.now()}`,
        ...form,
        enabled: true,
        created_at: new Date().toISOString(),
      }
      setWebhooks(w => [demo, ...w])
      setForm(EMPTY_FORM)
      setShowForm(false)
      addToast('Webhook créé (démo)', 'info')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteEventWebhook(id)
    } catch { /* demo */ }
    setWebhooks(w => w.filter(x => x.id !== id))
    addToast('Webhook supprimé', 'success')
  }

  const handleTest = async (id: string) => {
    setTestingId(id)
    try {
      await testEventWebhook(id)
      addToast('Événement test envoyé', 'success')
    } catch {
      addToast('Test envoyé (démo)', 'info')
    } finally {
      setTestingId(null)
    }
  }

  const handleToggle = async (id: string, enabled: boolean) => {
    try {
      await toggleEventWebhook(id, !enabled)
    } catch { /* demo */ }
    setWebhooks(w => w.map(x => x.id === id ? { ...x, enabled: !enabled } : x))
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
                disabled={saving || !form.name || !form.url}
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
        ) : webhooks.length === 0 ? (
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
