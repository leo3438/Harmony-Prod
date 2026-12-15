import { Segmented } from '../../components/ui/Segmented'
import { LoadError } from '../../components/ui/LoadError'
import { errorMessage } from '../../api/errors'
import { useState, useEffect, useCallback } from 'react'
import {
  Plus, Trash2, ToggleLeft, ToggleRight,
  AlertTriangle, CheckCircle2, Loader2, X, RefreshCw,
  Cpu, MemoryStick, HardDrive, Zap
} from '../../components/ui/icon'
import { useAppStore } from '../../store/appStore'
import {
  listRules, createRule, updateRule, deleteRule, toggleRule,
  listEvents, acknowledgeEvent, listChannels, channelLabel,
} from '../../api/monitoring/alerts'
import type {
  AlertRule, AlertEvent, AlertMetric, AlertSeverity, AlertTarget, WebhookType, NotificationChannel,
} from '../../api/monitoring/alerts'
import { Link } from 'react-router-dom'
import { useAuthStore } from '../../store/authStore'
import { canChange } from '../../store/roles'
import clsx from 'clsx'
import { format, parseISO } from 'date-fns'
import { fr } from 'date-fns/locale'
import { Swap } from '../../components/ui/Swap'
import { Header } from '../../components/layout/Header'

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

const DURATIONS = [0, 1, 5, 10, 15, 30, 60]

// Proxmox ne donne pas le disque ni le swap d'une machine sans agent : processeur et mémoire seulement
const METRICS: Record<AlertTarget, AlertMetric[]> = {
  node: ['cpu', 'mem', 'disk', 'swap'],
  vm:   ['cpu', 'mem'],
}

/** Ce que surveille une règle, en clair. */
function ruleScope(rule: Pick<AlertRule, 'target' | 'node' | 'vmid'>): string {
  if (rule.target === 'vm') {
    if (rule.vmid) return `Machine ${rule.vmid}`
    return rule.node ? `Machines de ${rule.node}` : 'Toutes les machines'
  }
  return rule.node ? `Nœud ${rule.node}` : 'Tous les nœuds'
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
      {s === 'critical' ? 'critique' : 'avertissement'}
    </span>
  )
}

// ── Formulaire règle ──────────────────────────────────────────────────────────

interface RuleFormProps {
  initial?: Partial<AlertRule>
  clusters: { id: string; name: string }[]
  channels: NotificationChannel[]
  onSave: (data: any) => Promise<void>
  onCancel: () => void
}

function RuleForm({ initial, clusters, channels, onSave, onCancel }: RuleFormProps) {
  const [name,        setName]        = useState(initial?.name ?? '')
  const [clusterId,   setClusterId]   = useState(initial?.cluster_id ?? clusters[0]?.id ?? '')
  const [target,      setTarget]      = useState<AlertTarget>(initial?.target ?? 'node')
  const [node,        setNode]        = useState(initial?.node ?? '')
  const [vmid,        setVmid]        = useState(initial?.vmid ?? '')
  const [metric,      setMetric]      = useState<AlertMetric>(initial?.metric ?? 'cpu')
  const [threshold,   setThreshold]   = useState(String(initial?.threshold ?? 80))
  const [severity,    setSeverity]    = useState<AlertSeverity>(initial?.severity ?? 'warning')
  const [webhookUrl,  setWebhookUrl]  = useState(initial?.webhook_url ?? '')
  const [webhookType, setWebhookType] = useState<WebhookType>(initial?.webhook_type ?? 'generic')
  const [duration,    setDuration]    = useState(initial?.duration_minutes ?? 0)
  const [channelIds,  setChannelIds]  = useState<string[]>(initial?.channel_ids ?? [])
  const [saving, setSaving] = useState(false)

  const changeTarget = (t: AlertTarget) => {
    setTarget(t)
    if (!METRICS[t].includes(metric)) setMetric('cpu')
  }

  const toggleChannel = (id: string) =>
    setChannelIds(ids => ids.includes(id) ? ids.filter(i => i !== id) : [...ids, id])

  const handleSubmit = async () => {
    setSaving(true)
    try {
      await onSave({
        name, cluster_id: clusterId, target, node: node.trim() || null,
        vmid: target === 'vm' ? vmid.trim() || null : null,
        metric, threshold: parseFloat(threshold), severity,
        webhook_url: webhookUrl.trim() || null, webhook_type: webhookType,
        duration_minutes: duration, channel_ids: channelIds,
        ...(initial?.id ? { enabled: Boolean(initial.enabled) } : {}),
      })
    } finally {
      setSaving(false)
    }
  }

  const inputCls = "field w-full"

  return (
    <div className="space-y-3">
      <Segmented label="Surveiller" value={target} onChange={changeTarget}
                 options={[{ value: 'node', label: 'Nœuds' }, { value: 'vm', label: 'Machines' }]} />
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <label className="block text-xs text-gray-400 mb-1">Nom de la règle</label>
          <input value={name} onChange={e => setName(e.target.value)}
                 placeholder="ex. CPU critique prod" className={inputCls} />
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Cluster</label>
          <select value={clusterId} onChange={e => setClusterId(e.target.value)}
                  className={inputCls}>
            {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Nœud <span className="text-gray-600">(vide = tous)</span></label>
          <input value={node} onChange={e => setNode(e.target.value)}
                 placeholder="Nom du nœud" className={inputCls} />
        </div>
        {target === 'vm' && (
          <div>
            <label className="block text-xs text-gray-400 mb-1">Machine <span className="text-gray-600">(vide = toutes)</span></label>
            <input value={vmid} onChange={e => setVmid(e.target.value.replace(/\D/g, ''))}
                   inputMode="numeric" placeholder="Numéro, ex. 101" aria-label="Machine" className={inputCls} />
          </div>
        )}
        <div>
          <label className="block text-xs text-gray-400 mb-1">Métrique</label>
          <select value={metric} onChange={e => setMetric(e.target.value as AlertMetric)}
                  className={inputCls}>
            {METRICS[target].map(m => <option key={m} value={m}>{METRIC_LABEL[m]} (%)</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Seuil (%)</label>
          <input type="number" min="1" max="100" value={threshold}
                 onChange={e => setThreshold(e.target.value)}
                 className={inputCls} />
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Pendant</label>
          <select value={duration} onChange={e => setDuration(Number(e.target.value))}
                  aria-label="Pendant" className={inputCls}>
            {DURATIONS.map(d => (
              <option key={d} value={d}>{d ? `au moins ${d} min` : 'dès le dépassement'}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Sévérité</label>
          <select value={severity} onChange={e => setSeverity(e.target.value as AlertSeverity)}
                  className={inputCls}>
            <option value="warning">Avertissement</option>
            <option value="critical">Critique</option>
          </select>
        </div>
        <fieldset className="col-span-2">
          <legend className="block text-xs text-gray-400 mb-1">Prévenir par</legend>
          {channels.length === 0 ? (
            <p className="text-xs text-gray-500">
              Aucun canal configuré. <Link to="/notifications" className="text-harmony-400 hover:underline">
              Ajouter un e-mail, Telegram ou Slack</Link>
            </p>
          ) : (
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {channels.map(c => (
                <label key={c.id} className="flex items-center gap-1.5 text-sm text-gray-300">
                  <input type="checkbox" checked={channelIds.includes(c.id)} onChange={() => toggleChannel(c.id)} />
                  {channelLabel(c)}
                  {!c.enabled && <span className="text-xs text-gray-500">(désactivé)</span>}
                </label>
              ))}
            </div>
          )}
        </fieldset>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Type webhook</label>
          <select value={webhookType} onChange={e => setWebhookType(e.target.value as WebhookType)}
                  className={inputCls}>
            <option value="generic">JSON générique</option>
            <option value="slack">Slack</option>
            <option value="discord">Discord</option>
          </select>
        </div>
        <div className="col-span-2">
          <label className="block text-xs text-gray-400 mb-1">URL Webhook <span className="text-gray-600">(optionnel)</span></label>
          <input value={webhookUrl} onChange={e => setWebhookUrl(e.target.value)}
                 placeholder="https://hooks.slack.com/..." className={inputCls} />
        </div>
      </div>
      <div className="flex gap-2 pt-1">
        <button onClick={handleSubmit} disabled={!name || saving}
                className="btn bp">
          <Swap>{saving ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}</Swap>
          {initial?.id ? 'Enregistrer' : 'Créer la règle'}
        </button>
        <button onClick={onCancel}
                className="text-sm text-gray-400 hover:text-gray-200 px-4 py-2 rounded-lg transition-colors"
                style={{ backgroundColor: 'var(--hov)', border: '1px solid var(--line)' }}>
          Annuler
        </button>
      </div>
    </div>
  )
}

// ── Page principale ───────────────────────────────────────────────────────────

export default function Alerts() {
  const { clusters, addToast } = useAppStore(s => ({ clusters: s.clusters, addToast: s.addToast }))
  const admin = canChange(useAuthStore(s => s.user))
  const clusterName = (id: string) => clusters.find(c => c.id === id)?.name ?? id

  const [rules,        setRules]        = useState<AlertRule[]>([])
  const [channels,     setChannels]     = useState<NotificationChannel[]>([])
  const [events,       setEvents]       = useState<AlertEvent[]>([])
  const [loading,      setLoading]      = useState(true)
  const [showForm,     setShowForm]     = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [editRule,     setEditRule]     = useState<AlertRule | null>(null)
  const [tab,          setTab]          = useState<'active' | 'history'>('active')
  const [ackLoading,   setAckLoading]   = useState<string | null>(null)
  const [deleteLoading, setDeleteLoading] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [r, e, c] = await Promise.all([
        listRules(),
        listEvents(),
        admin ? listChannels() : Promise.resolve([]),  // canaux réservés aux admins
      ])
      setRules(r)
      setEvents(e)
      setChannels(c)
      setError(null)
    } catch (e) {
      setRules([])
      setEvents([])
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [admin])

  useEffect(() => { load() }, [load])

  const activeEvents   = events.filter(e => e.status === 'active')
  const resolvedEvents = events.filter(e => e.status === 'resolved')
  const visibleEvents  = tab === 'active' ? activeEvents : resolvedEvents

  // ── Actions ──────────────────────────────────────────────────────────────────

  const handleCreateRule = async (data: any) => {
    try {
      const rule = await createRule(data)
      setRules(prev => [rule, ...prev])
      addToast(`Règle "${rule.name}" créée`, 'success')
      setShowForm(false)
    } catch (e: unknown) {
      addToast(`Échec: ${errorMessage(e)}`, 'error')
    }
  }

  const handleUpdateRule = async (data: any) => {
    if (!editRule) return
    try {
      const rule = await updateRule(editRule.id, data)
      setRules(prev => prev.map(r => r.id === editRule.id ? rule : r))
      addToast('Règle mise à jour', 'success')
      setEditRule(null)
    } catch (e: unknown) {
      addToast(`Échec: ${errorMessage(e)}`, 'error')
    }
  }

  const handleToggle = async (rule: AlertRule) => {
    try {
      const updated = await toggleRule(rule.id)
      setRules(prev => prev.map(r => r.id === rule.id ? updated : r))
    } catch (e) {
      addToast(`Règle non modifiée : ${errorMessage(e)}`, 'error')
    }
  }

  const handleDeleteRule = async (id: string) => {
    setDeleteLoading(id)
    try {
      await deleteRule(id)
      setRules(prev => prev.filter(r => r.id !== id))
      addToast('Règle supprimée', 'success')
    } catch (e) {
      addToast(`Règle non supprimée : ${errorMessage(e)}`, 'error')
    } finally {
      setDeleteLoading(null)
    }
  }

  const handleAck = async (eventId: string) => {
    setAckLoading(eventId)
    try {
      await acknowledgeEvent(eventId)
      setEvents(prev => prev.map(e =>
        e.id === eventId ? { ...e, status: 'resolved', resolved_at: new Date().toISOString() } : e
      ))
      addToast('Alerte acquittee', 'success')
    } catch (e) {
      addToast(`Alerte non acquittee : ${errorMessage(e)}`, 'error')
    } finally {
      setAckLoading(null)
    }
  }

  // ── Rendu ─────────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col h-full">
      <Header title="Alertes" subtitle={<>{activeEvents.length > 0 ? <span className="text-red-400">{activeEvents.length} alerte{activeEvents.length > 1 ? 's' : ''} active{activeEvents.length > 1 ? 's' : ''}</span> : !error && <span className="text-emerald-400">Aucune alerte active</span> } {' '}· {rules.length} règle{rules.length > 1 ? 's' : ''}</>} actions={<>
<button
          onClick={load}
          className="p-1.5 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-[var(--hov)]"
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
        </button>
</>} clusterPicker={false} />
<div className="px-4 md:px-6 pt-4 pb-16 flex-1 overflow-auto space-y-6">
<LoadError message={error} />

      {/* Alertes actives / historique */}
      <div className="card space-y-4">
        <div className="flex items-center justify-between">
          <Segmented label="Alertes" value={tab} onChange={setTab} options={[
            { value: 'active', label: `Actives ${activeEvents.length}` },
            { value: 'history', label: `Historique ${resolvedEvents.length}` },
          ]} />
        </div>

        {loading ? (
          <div className="animate-pulse space-y-2">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="h-14 rounded" style={{ backgroundColor: 'var(--hov)' }} />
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
                    backgroundColor: 'var(--surf)',
                    border: `1px solid ${ev.status === 'active'
                      ? ev.severity === 'critical' ? 'var(--err)' : 'var(--warn)'
                      : 'var(--line)'}`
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
                      {ev.vmid ? `${ev.vm_name ?? 'Machine'} (${ev.vmid}) sur ${ev.node}` : ev.node}
                      {' · '}{clusterName(ev.cluster_id)} · {fmtDate(ev.fired_at)}
                      {ev.resolved_at && <span className="ml-1 text-emerald-500">· résolu {fmtDate(ev.resolved_at)}</span>}
                    </p>
                  </div>
                  {ev.status === 'active' && (
                    <button
                      onClick={() => handleAck(ev.id)}
                      disabled={isAcking}
                      title="Acquitter"
                      className="flex-shrink-0 text-gray-500 hover:text-gray-300 p-1 rounded"
                    >
                      <Swap>{isAcking ? <Loader2 size={13} className="animate-spin" /> : <X size={13} />}</Swap>
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="card space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">Règles de seuil</h2>
          <button
            onClick={() => { setShowForm(true); setEditRule(null) }}
            className="btn bp"
          >
            <Plus size={13} />
            Nouvelle règle
          </button>
        </div>

        {showForm && (
          <div className="rounded-lg p-4" style={{ backgroundColor: 'var(--hov)', border: '1px solid var(--line)' }}>
            <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Nouvelle règle</h3>
            <RuleForm clusters={clusters} channels={channels} onSave={handleCreateRule} onCancel={() => setShowForm(false)} />
          </div>
        )}

        {loading ? (
          <div className="animate-pulse space-y-2">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="h-12 rounded" style={{ backgroundColor: 'var(--hov)' }} />
            ))}
          </div>
        ) : rules.length === 0 ? (
          <p className="text-sm text-gray-500 text-center py-6">
            Aucune règle configurée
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
                      backgroundColor: 'var(--surf)',
                      border: `1px solid ${rule.enabled ? 'var(--line)' : 'var(--hov)'}`,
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
                          {rule.duration_minutes > 0 && ` pendant ${rule.duration_minutes} min`}
                        </span>
                      </div>
                      <p className="text-xs text-gray-500 mt-0.5">
                        {clusterName(rule.cluster_id)} · {ruleScope(rule)}
                        {rule.channel_ids.length > 0 && (
                          <span> · {channels.filter(c => rule.channel_ids.includes(c.id)).map(channelLabel).join(', ')}</span>
                        )}
                        {rule.webhook_url && (
                          <span className="ml-1 text-harmony-500">· webhook {rule.webhook_type}</span>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <button
                        onClick={() => handleToggle(rule)}
                        title={rule.enabled ? 'Désactiver' : 'Activer'}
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
                        <Swap>{isDeleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}</Swap>
                      </button>
                    </div>
                  </div>

                  {isEditing && (
                    <div className="mt-1 rounded-lg p-4" style={{ backgroundColor: 'var(--hov)', border: '1px solid var(--line)' }}>
                      <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Modifier la règle</h3>
                      <RuleForm
                        initial={rule}
                        clusters={clusters}
                        channels={channels}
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
</div>
  )
}
