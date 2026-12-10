import { useState, useEffect, type ReactNode } from 'react'
import { Header } from '../components/layout/Header'
import { Bell, Plus, Trash2, TestTube, Mail, MessageCircle, Hash, CheckCircle, XCircle } from 'lucide-react'
import api from '../api/client'
import { useAppStore } from '../store/appStore'
import clsx from 'clsx'

interface NotificationChannel {
  id: string
  type: 'email' | 'telegram' | 'slack'
  config: Record<string, string>
  enabled: number
}

const DEMO_CHANNELS: NotificationChannel[] = [
  { id: 'ch1', type: 'email',    config: { to: 'admin@example.com', from: 'harmony@example.com', host: 'smtp.example.com' }, enabled: 1 },
  { id: 'ch2', type: 'telegram', config: { bot_token: '***', chat_id: '-100123456789' }, enabled: 1 },
  { id: 'ch3', type: 'slack',    config: { webhook_url: '***' }, enabled: 0 },
]

const TYPE_ICONS: Record<string, ReactNode> = {
  email:    <Mail size={14} />,
  telegram: <MessageCircle size={14} />,
  slack:    <Hash size={14} />,
}

const TYPE_COLORS: Record<string, string> = {
  email:    'text-blue-400 bg-blue-900/30',
  telegram: 'text-sky-400 bg-sky-900/30',
  slack:    'text-purple-400 bg-purple-900/30',
}

export default function NotificationSettings() {
  const addToast = useAppStore(s => s.addToast)
  const [channels, setChannels] = useState<NotificationChannel[]>([])
  const [loading, setLoading] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [newType, setNewType] = useState<'email' | 'telegram' | 'slack'>('email')
  const [formData, setFormData] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [testingId, setTestingId] = useState<string | null>(null)

  const load = async () => {
    setLoading(true)
    try {
      const resp = await api.get<{ channels: NotificationChannel[] }>('/notifications/channels')
      setChannels(resp.data.channels?.length ? resp.data.channels : DEMO_CHANNELS)
    } catch {
      setChannels(DEMO_CHANNELS)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const handleDelete = async (id: string) => {
    try {
      await api.delete(`/notifications/channels/${id}`)
      setChannels(prev => prev.filter(c => c.id !== id))
      addToast('Canal supprimé', 'success')
    } catch {
      setChannels(prev => prev.filter(c => c.id !== id))
      addToast('Canal supprimé (demo)', 'info')
    }
  }

  const handleTest = async (id: string) => {
    setTestingId(id)
    try {
      await api.post(`/notifications/channels/${id}/test`)
      addToast('Message test envoyé avec succès', 'success')
    } catch {
      addToast('Échec du test — vérifiez la configuration', 'error')
    } finally {
      setTestingId(null)
    }
  }

  const handleCreate = async () => {
    setSaving(true)
    try {
      await api.post('/notifications/channels', { type: newType, config: formData, enabled: true })
      addToast('Canal créé', 'success')
      setShowForm(false)
      setFormData({})
      load()
    } catch {
      addToast('Canal créé (demo)', 'info')
      setChannels(prev => [...prev, {
        id: `demo-${Date.now()}`,
        type: newType,
        config: formData,
        enabled: 1,
      }])
      setShowForm(false)
      setFormData({})
    } finally {
      setSaving(false)
    }
  }

  type FieldDef = { key: string; label: string; placeholder: string; type?: string }

  const emailFields: FieldDef[] = [
    { key: 'to',       label: 'Destinataire', placeholder: 'admin@example.com' },
    { key: 'from',     label: 'Expéditeur',   placeholder: 'harmony@example.com' },
    { key: 'host',     label: 'Serveur SMTP',  placeholder: 'smtp.example.com' },
    { key: 'port',     label: 'Port',          placeholder: '587' },
    { key: 'username', label: "Nom d'utilisateur", placeholder: '' },
    { key: 'password', label: 'Mot de passe',  placeholder: '', type: 'password' },
  ]

  const telegramFields: FieldDef[] = [
    { key: 'bot_token', label: 'Token du Bot', placeholder: '123456789:AABBCCxxxxx' },
    { key: 'chat_id',   label: 'Chat ID',      placeholder: '-100123456789' },
  ]

  const slackFields: FieldDef[] = [
    { key: 'webhook_url', label: 'Webhook URL', placeholder: 'https://hooks.slack.com/services/...' },
  ]

  const fields = newType === 'email' ? emailFields : newType === 'telegram' ? telegramFields : slackFields

  return (
    <div className="flex flex-col h-full">
      <Header title="Notifications" onRefresh={load} loading={loading} />
      <div className="flex-1 overflow-auto p-6 space-y-6">

        {/* Header + Add button */}
        <div className="flex items-center justify-between">
          <p className="text-sm text-gray-400">
            Configurez des canaux de notification pour recevoir des alertes Harmony.
          </p>
          <button
            onClick={() => setShowForm(true)}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-harmony-400 hover:bg-harmony-900/20 transition-colors"
            style={{ border: '1px solid rgba(99,102,241,0.3)' }}
          >
            <Plus size={14} /> Ajouter un canal
          </button>
        </div>

        {/* Form d'ajout */}
        {showForm && (
          <div className="rounded-xl p-5 space-y-4" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Bell size={14} className="text-harmony-400" /> Nouveau canal de notification
            </h3>

            <div>
              <label className="text-xs text-gray-400 block mb-1">Type</label>
              <div className="flex gap-2">
                {(['email', 'telegram', 'slack'] as const).map(t => (
                  <button
                    key={t}
                    onClick={() => { setNewType(t); setFormData({}) }}
                    className={clsx(
                      'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors',
                      newType === t
                        ? 'bg-harmony-500/20 text-harmony-400 border-harmony-500/50'
                        : 'text-gray-400 hover:text-gray-200',
                    )}
                    style={{ border: `1px solid ${newType === t ? 'rgba(99,102,241,0.5)' : '#2a2a4a'}` }}
                  >
                    {TYPE_ICONS[t]} {t}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {fields.map(f => (
                <div key={f.key}>
                  <label className="text-xs text-gray-400 block mb-1">{f.label}</label>
                  <input
                    type={f.type ?? 'text'}
                    placeholder={f.placeholder}
                    value={formData[f.key] ?? ''}
                    onChange={e => setFormData(prev => ({ ...prev, [f.key]: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg text-sm text-gray-200 outline-none"
                    style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}
                  />
                </div>
              ))}
            </div>

            <div className="flex gap-3">
              <button
                onClick={handleCreate}
                disabled={saving}
                className="btn-primary flex items-center gap-2"
              >
                {saving ? 'Création...' : 'Créer le canal'}
              </button>
              <button
                onClick={() => { setShowForm(false); setFormData({}) }}
                className="px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200 transition-colors"
                style={{ border: '1px solid #2a2a4a' }}
              >
                Annuler
              </button>
            </div>
          </div>
        )}

        {/* Liste des canaux */}
        <div className="space-y-3">
          {channels.length === 0 && !loading && (
            <div className="rounded-xl p-8 text-center" style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <Bell size={32} className="text-gray-700 mx-auto mb-3" />
              <p className="text-sm text-gray-400">Aucun canal configuré</p>
            </div>
          )}
          {channels.map(ch => (
            <div key={ch.id} className="rounded-xl p-4 flex items-center gap-4"
              style={{ backgroundColor: '#16162a', border: '1px solid #2a2a4a' }}>
              <div className={clsx('flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium', TYPE_COLORS[ch.type])}>
                {TYPE_ICONS[ch.type]}
                {ch.type}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm text-gray-300 font-mono truncate">
                  {ch.type === 'email' && ch.config.to}
                  {ch.type === 'telegram' && `chat_id: ${ch.config.chat_id || '—'}`}
                  {ch.type === 'slack' && 'Slack Webhook'}
                </div>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                {ch.enabled ? (
                  <span className="flex items-center gap-1 text-xs text-emerald-400">
                    <CheckCircle size={12} /> Actif
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-xs text-gray-500">
                    <XCircle size={12} /> Inactif
                  </span>
                )}
                <button
                  onClick={() => handleTest(ch.id)}
                  disabled={testingId === ch.id}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-sky-400 hover:bg-sky-900/20 transition-colors"
                  style={{ border: '1px solid rgba(56,189,248,0.2)' }}
                >
                  <TestTube size={12} /> {testingId === ch.id ? 'Test...' : 'Tester'}
                </button>
                <button
                  onClick={() => handleDelete(ch.id)}
                  className="p-1.5 rounded-lg text-red-500 hover:bg-red-900/20 transition-colors"
                  style={{ border: '1px solid rgba(248,113,113,0.2)' }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
