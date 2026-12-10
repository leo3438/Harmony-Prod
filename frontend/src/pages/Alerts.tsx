import { useState, useEffect, useCallback } from 'react'
import {
  Bell, Plus, Trash2, ToggleLeft, ToggleRight,
  AlertTriangle, CheckCircle2, Loader2, X, RefreshCw,
  Cpu, MemoryStick, HardDrive, Zap
} from 'lucide-react'
import { useAppStore } from '../store/appStore'
import {
  listRules, createRule, updateRule, deleteRule, toggleRule,
  listEvents, acknowledgeEvent,
} from '../api/alerts'
import type { AlertRule, AlertEvent, AlertMetric, AlertSeverity, WebhookType } from '../api/alerts'
import clsx from 'clsx'
import { format, parseISO } from 'date-fns'
import { fr } from 'date-fns/locale'

// ── Données démo ──────────────────────────────────────────────────────────────

const DEMO_RULES: AlertRule[] = [
  { id: 'r1', name: 'CPU critique pve-01', cluster_id: 'pve-prod', node: 'pve-01', metric: 'cpu',  threshold: 90, severity: 'critical', webhook_type: 'slack',   enabled: 1, created_at: '2024-01-10 08:00:00' },
  { id: 'r2', name: 'RAM warning globale', cluster_id: 'pve-prod', node: null,     metric: 'mem',  threshold: 80, severity: 'warning',  webhook_type: 'discord', enabled: 1, created_at: '2024-01-12 10:00:00' },
  { id: 'r3', name: 'Disque local > 85%',  cluster_id: 'pve-dev',  node: 'dev-01', metric: 'disk', threshold: 85, severity: 'warning',  webhook_type: 'generic', enabled: 0, created_at: '2024-01-15 14:00:00' },
]

const DEMO_EVENTS: AlertEvent[] = [
  { id: 'e1', rule_id: 'r1', rule_name: 'CPU critique pve-01', cluster_id: 'pve-prod', node: 'pve-01', metric: 'cpu',  value: 94.2, threshold: 90, severity: 'critical', status: 'active',   fired_at: new Date(Date.now() - 600000).toISOString(), resolved_at: null },
  { id: 'e2', rule_id: 'r2', rule_name: 'RAM warning globale',  cluster_id: 'pve-prod', node: 'pve-02', metric: 'mem',  value: 83.7, threshold: 80, severity: 'warning',  status: 'active',   fired_at: new Date(Date.now() - 3600000).toISOString(), resolved_at: null },
  { id: 'e3', rule_id: 'r2', rule_name: 'RAM warning globale',  cluster_id: 'pve-prod', node: 'pve-01', metric: 'mem',  value: 76.1, threshold: 80, severity: 'warning',  status: 'resolved', fired_at: new Date(Date.now() - 7200000).toISOString(), resolved_at: new Date(Date.now() - 1800000).toISOString() },
]

// ── Helpers ───────────────────────────────────────────────────────────────────

const METRIC_ICON: Record<AlertMetric, React.ReactNode> = {
  cpu:  <Cpu size={13} />,
  mem:  <MemoryStick size={13} />,
  disk: <HardDrive size={13} />,
  swap: <Zap size={13} />,
}
const METRIC_LABEL: Record<AlertMetric, string> = {
  cpu: 'CPU', mem: 'RAM', disk: 'Disque', swap: 'Swap',
}

function fmtDate(s: string) {
  try { return format(parseISO(s), 'dd MMM HH:mm', { locale: fr }) }
  catch { return s }
}

function SeverityBadge({ s }: { s: AlertSeverity }) {
  return (
    <span className={clsx(
      'text-[11px] font-medium px-1.5 py-0.5 rounded',
      s === 'critical'
        ? 'bg-red-900/50 text-red-300'
        : 'bg-yellow-900/50 text-yellow-300'
    )}>
      {s === 'critical' ? 'critique' : 'warning'}
    </span>
  )
}

// ── Formulaire règle ──────────────────────────────────────────────────────────

interface RuleFormProps {
  initial?: Partial<AlertRule>
  clusters: { id: string; name: string }[]
  onSave: (data: any) => Promise<void>
  onCancel: () => void
}

function RuleForm({ initial, clusters, onSave, onCancel }: RuleFormProps) {
  const [name,        setName]        = useState(initial?.name ?? '')
  const [clusterId,   setClusterId]   = useState(initial?.cluster_id ?? clusters[0]?.id ?? '')
  const [node,        setNode]        = useState(initial?.node ?? '')
  const [metric,      setMetric]      = useState<AlertMetric>(initial?.metric ?? 'cpu')
  const [threshold,   setThreshold]   = useState(String(initial?.threshold ?? 80))
  const [severity,    setSeverity]    = useState<AlertSeverity>(initial?.severity ?? 'warning')
  const [webhookUrl,  setWebhookUrl]  = useState(initial?.webhook_url ?? '')
  const [webhookType, setWebhookType] = useState<WebhookType>(initial?.webhook_type ?? 'generic')
  const [saving, setSaving] = useState(false)

  const handleSubmit = async () => {
    setSaving(true)
    try {
      await onSave({
        name, cluster_id: clusterId, node: node.trim() || null,
        metric, threshold: parseFloat(threshold), severity,
        webhook_url: webhookUrl.trim() || null, webhook_type: webhookType,
      })
    } finally {
      setSaving(false)
    }
  }

  const inputCls = "w-full text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-harmony-500"
  const inputStyle = { backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <label className="block text-xs text-gray-400 mb-1">Nom de la règle</label>
          <input value={name} onChange={e => setName(e.target.value)}
                 placeholder="ex: CPU critique prod" className={inputCls} style={inputStyle} />
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Cluster</label>
          <select value={clusterId} onChange={e => setClusterId(e.target.value)}
                  className={inputCls} style={inputStyle}>
            {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Noeud <span className="text-gray-600">(vide = tous)</span></label>
          <input value={node} onChange={e => setNode(e.target.value)}
                 placeholder="ex: pve-01" className={inputCls} style={inputStyle} />
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Metrique</label>
          <select value={metric} onChange={e => setMetric(e.target.value as AlertMetric)}
                  className={inputCls} style={inputStyle}>
            <option value="cpu">CPU (%)</option>
            <option value="mem">RAM (%)</option>
            <option value="disk">Disque (%)</option>
            <option value="swap">Swap (%)</option>
          </select>
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Seuil (%)</label>
          <input type="number" min="1" max="100" value={threshold}
                 onChange={e => setThreshold(e.target.value)}
                 className={inputCls} style={inputStyle} />
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Severite</label>
          <select value={severity} onChange={e => setSeverity(e.target.value as AlertSeverity)}
                  className={inputCls} style={inputStyle}>
            <option value="warning">Warning</option>
            <option value="critical">Critique</option>
          </select>
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Type webhook</label>
          <select value={webhookType} onChange={e => setWebhookType(e.target.value as WebhookType)}
                  className={inputCls} style={inputStyle}>
            <option value="generic">Generic JSON</option>
            <option value="slack">Slack</option>
            <option value="discord">Discord</option>
          </select>
        </div>
        <div className="col-span-2">
          <label className="block text-xs text-gray-400 mb-1">URL Webhook <span className="text-gray-600">(optionnel)</span></label>
          <input value={webhookUrl} onChange={e => setWebhookUrl(e.target.value)}
                 placeholder="https://hooks.slack.com/..." className={inputCls} style={inputStyle} />
        </div>
      </div>
      <div className="flex gap-2 pt-1">
        <button onClick={handleSubmit} disabled={!name || saving}
                className="btn-primary flex items-center gap-2 px-4 py-2 text-sm">
          {saving ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
          {initial?.id ? 'Enregistrer' : 'Creer la regle'}
        </button>
        <button onClick={onCancel}
                className="text-sm text-gray-400 hover:text-gray-200 px-4 py-2 rounded-lg transition-colors"
                style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}>
          Annuler
        </button>
      </div>
    </div>
  )
}

// ── Page principale ───────────────────────────────────────────────────────────

export default function Alerts() {
  const { clusters, addToast } = useAppStore(s => ({ clusters: s.clusters, addToast: s.addToast }))

  const [rules,        setRules]        = useState<AlertRule[]>([])
  const [events,       setEvents]       = useState<AlertEvent[]>([])
  const [loading,      setLoading]      = useState(true)
  const [showForm,     setShowForm]     = useState(false)
  const [editRule,     setEditRule]     = useState<AlertRule | null>(null)
  const [tab,          setTab]          = useState<'active' | 'history'>('active')
  const [ackLoading,   setAckLoading]   = useState<string | null>(null)
  const [deleteLoading, setDeleteLoading] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [r, e] = await Promise.all([
        listRules().catch(() => DEMO_RULES),
        listEvents().catch(() => DEMO_EVENTS),
      ])
      setRules(r)
      setEvents(e)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const activeEvents   = events.filter(e => e.status === 'active')
  const resolvedEvents = events.filter(e => e.status === 'resolved')
  const visibleEvents  = tab === 'active' ? activeEvents : resolvedEvents

  // ── Actions ──────────────────────────────────────────────────────────────────

  const handleCreateRule = async (data: any) => {
    try {
      const rule = await createRule(data).catch(async () => {
        // Demo: create locally
        const fake: AlertRule = { ...data, id: crypto.randomUUID(), enabled: 1, created_at: new Date().toISOString() }
        return fake
      })
      setRules(prev => [rule, ...prev])
      addToast(`Regle "${rule.name}" creee`, 'success')
      setShowForm(false)
    } catch (e: unknown) {
      addToast(`Echec: ${e instanceof Error ? e.message : e}`, 'error')
    }
  }

  const handleUpdateRule = async (data: any) => {
    if (!editRule) return
    try {
      const rule = await updateRule(editRule.id, data).catch(async () => {
        return { ...editRule, ...data }
      })
      setRules(prev => prev.map(r => r.id === editRule.id ? rule : r))
      addToast('Regle mise a jour', 'success')
      setEditRule(null)
    } catch (e: unknown) {
      addToast(`Echec: ${e instanceof Error ? e.message : e}`, 'error')
    }
  }

  const handleToggle = async (rule: AlertRule) => {
    try {
      const updated = await toggleRule(rule.id).catch(() => ({ ...rule, enabled: rule.enabled ? 0 : 1 }))
      setRules(prev => prev.map(r => r.id === rule.id ? updated : r))
    } catch { /* ignore */ }
  }

  const handleDeleteRule = async (id: string) => {
    setDeleteLoading(id)
    try {
      await deleteRule(id).catch(() => {})
      setRules(prev => prev.filter(r => r.id !== id))
      addToast('Regle supprimee', 'success')
    } finally {
      setDeleteLoading(null)
    }
  }

  const handleAck = async (eventId: string) => {
    setAckLoading(eventId)
    try {
      await acknowledgeEvent(eventId).catch(() => {})
      setEvents(prev => prev.map(e =>
        e.id === eventId ? { ...e, status: 'resolved', resolved_at: new Date().toISOString() } : e
      ))
      addToast('Alerte acquittee', 'success')
    } finally {
      setAckLoading(null)
    }
  }

  // ── Rendu ─────────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-white flex items-center gap-2">
            <Bell size={20} className="text-harmony-400" />
            Alertes
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {activeEvents.length > 0
              ? <span className="text-red-400">{activeEvents.length} alerte{activeEvents.length > 1 ? 's' : ''} active{activeEvents.length > 1 ? 's' : ''}</span>
              : <span className="text-emerald-400">Aucune alerte active</span>
            }
            {' '}· {rules.length} regle{rules.length > 1 ? 's' : ''}
          </p>
        </div>
        <button
          onClick={load}
          className="p-1.5 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-[#1a1a2e]"
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      {/* Alertes actives / historique */}
      <div className="card space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex gap-1 p-1 rounded-lg" style={{ backgroundColor: '#1a1a2e' }}>
            {(['active', 'history'] as const).map(t => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={clsx(
                  'px-3 py-1.5 rounded text-xs font-medium transition-colors',
                  tab === t
                    ? 'bg-harmony-600 text-white'
                    : 'text-gray-400 hover:text-gray-200'
                )}
              >
                {t === 'active' ? `Actives (${activeEvents.length})` : `Historique (${resolvedEvents.length})`}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="animate-pulse space-y-2">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="h-14 rounded" style={{ backgroundColor: '#1a1a2e' }} />
            ))}
          </div>
        ) : visibleEvents.length === 0 ? (
          <div className="text-center py-8">
            <CheckCircle2 size={28} className="mx-auto text-emerald-500 mb-2" />
            <p className="text-sm text-gray-500">
              {tab === 'active' ? 'Aucune alerte active' : 'Aucun historique'}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {visibleEvents.map(ev => {
              const isAcking = ackLoading === ev.id
              return (
                <div
                  key={ev.id}
                  className="flex items-start gap-3 px-4 py-3 rounded-lg"
                  style={{
                    backgroundColor: '#16162a',
                    border: `1px solid ${ev.status === 'active'
                      ? ev.severity === 'critical' ? '#7f1d1d' : '#78350f'
                      : '#2a2a4a'}`
                  }}
                >
                  <div className="mt-0.5 flex-shrink-0">
                    {ev.status === 'active'
                      ? <AlertTriangle size={15} className={ev.severity === 'critical' ? 'text-red-400' : 'text-yellow-400'} />
                      : <CheckCircle2 size={15} className="text-emerald-400" />
                    }
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium text-white">{ev.rule_name}</span>
                      <SeverityBadge s={ev.severity} />
                      <span className="flex items-center gap-1 text-xs text-gray-500">
                        {METRIC_ICON[ev.metric]}
                        {METRIC_LABEL[ev.metric]} : <span className={ev.status === 'active' ? 'text-white font-mono' : 'text-gray-400 font-mono'}>{ev.value.toFixed(1)}%</span>
                        <span className="text-gray-600">/ {ev.threshold}%</span>
                      </span>
                    </div>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {ev.node} · {ev.cluster_id} · {fmtDate(ev.fired_at)}
                      {ev.resolved_at && <span className="ml-1 text-emerald-500">· resolu {fmtDate(ev.resolved_at)}</span>}
                    </p>
                  </div>
                  {ev.status === 'active' && (
                    <button
                      onClick={() => handleAck(ev.id)}
                      disabled={isAcking}
                      title="Acquitter"
                      className="flex-shrink-0 text-gray-500 hover:text-gray-300 p-1 rounded"
                    >
                      {isAcking ? <Loader2 size={13} className="animate-spin" /> : <X size={13} />}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Règles */}
      <div className="card space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">Regles de seuil</h2>
          <button
            onClick={() => { setShowForm(true); setEditRule(null) }}
            className="btn-primary flex items-center gap-1.5 px-3 py-1.5 text-xs"
          >
            <Plus size={13} />
            Nouvelle regle
          </button>
        </div>

        {/* Formulaire création */}
        {showForm && (
          <div className="rounded-lg p-4" style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}>
            <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Nouvelle regle</h3>
            <RuleForm clusters={clusters} onSave={handleCreateRule} onCancel={() => setShowForm(false)} />
          </div>
        )}

        {/* Liste règles */}
        {loading ? (
          <div className="animate-pulse space-y-2">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="h-12 rounded" style={{ backgroundColor: '#1a1a2e' }} />
            ))}
          </div>
        ) : rules.length === 0 ? (
          <p className="text-sm text-gray-500 text-center py-6">
            Aucune regle configuree
          </p>
        ) : (
          <div className="space-y-2">
            {rules.map(rule => {
              const isEditing = editRule?.id === rule.id
              const isDeleting = deleteLoading === rule.id
              return (
                <div key={rule.id}>
                  <div
                    className="flex items-center gap-3 px-4 py-3 rounded-lg"
                    style={{
                      backgroundColor: '#16162a',
                      border: `1px solid ${rule.enabled ? '#2a2a4a' : '#1a1a2e'}`,
                      opacity: rule.enabled ? 1 : 0.5,
                    }}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium text-white">{rule.name}</span>
                        <SeverityBadge s={rule.severity} />
                        <span className="flex items-center gap-1 text-xs text-gray-500">
                          {METRIC_ICON[rule.metric]}
                          {METRIC_LABEL[rule.metric]} &gt; {rule.threshold}%
                        </span>
                      </div>
                      <p className="text-xs text-gray-500 mt-0.5">
                        {rule.cluster_id}
                        {rule.node && <span> · {rule.node}</span>}
                        {rule.webhook_url && (
                          <span className="ml-1 text-harmony-500">· webhook {rule.webhook_type}</span>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <button
                        onClick={() => handleToggle(rule)}
                        title={rule.enabled ? 'Desactiver' : 'Activer'}
                        className="p-1 rounded text-gray-500 hover:text-gray-200"
                      >
                        {rule.enabled
                          ? <ToggleRight size={18} className="text-harmony-400" />
                          : <ToggleLeft size={18} />
                        }
                      </button>
                      <button
                        onClick={() => { setEditRule(rule); setShowForm(false) }}
                        title="Modifier"
                        className="p-1 rounded text-xs text-gray-500 hover:text-gray-200"
                      >
                        ✏️
                      </button>
                      <button
                        onClick={() => handleDeleteRule(rule.id)}
                        disabled={isDeleting}
                        title="Supprimer"
                        className="p-1 rounded text-red-500 hover:text-red-400"
                      >
                        {isDeleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                      </button>
                    </div>
                  </div>

                  {/* Formulaire édition inline */}
                  {isEditing && (
                    <div className="mt-1 rounded-lg p-4" style={{ backgroundColor: '#1a1a2e', border: '1px solid #2a2a4a' }}>
                      <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Modifier la regle</h3>
                      <RuleForm
                        initial={rule}
                        clusters={clusters}
                        onSave={handleUpdateRule}
                        onCancel={() => setEditRule(null)}
                      />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
