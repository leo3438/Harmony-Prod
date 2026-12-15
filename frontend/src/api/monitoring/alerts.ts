import api from '../client'

export type AlertMetric   = 'cpu' | 'mem' | 'disk' | 'swap'
export type AlertSeverity = 'warning' | 'critical'
export type AlertStatus   = 'active' | 'resolved'
export type WebhookType   = 'generic' | 'slack' | 'discord'
export type AlertTarget   = 'node' | 'vm'

export interface AlertRule {
  id:           string
  name:         string
  cluster_id:   string
  target:       AlertTarget   // ce que la règle surveille : les nœuds ou les machines
  node?:        string | null
  vmid?:        string | null // règle de machine : vide = toutes les machines
  metric:       AlertMetric
  threshold:    number        // 0-100
  severity:     AlertSeverity
  webhook_url?: string | null
  webhook_type: WebhookType
  enabled:      number        // 0 | 1
  created_at:   string
  duration_minutes: number    // seuil dépassé depuis au moins ce temps
  channel_ids:  string[]      // canaux de notification prévenus
}

export interface NotificationChannel {
  id:      string
  type:    'email' | 'telegram' | 'slack'
  config:  Record<string, string>
  enabled: number
}

export const listChannels = (): Promise<NotificationChannel[]> =>
  api.get<{ channels: NotificationChannel[] }>('/notifications/channels').then(r => r.data.channels)

/** Nom lisible d'un canal : son type et son destinataire. */
export function channelLabel(c: NotificationChannel): string {
  const kind = { email: 'E-mail', telegram: 'Telegram', slack: 'Slack' }[c.type]
  const to = c.type === 'email' ? c.config.to : c.type === 'telegram' ? c.config.chat_id : ''
  return to ? `${kind} (${to})` : kind
}

export interface AlertEvent {
  id:          string
  rule_id:     string
  rule_name:   string
  cluster_id:  string
  node:        string
  vmid?:       string | null
  vm_name?:    string | null
  metric:      AlertMetric
  value:       number
  threshold:   number
  severity:    AlertSeverity
  status:      AlertStatus
  fired_at:    string
  resolved_at: string | null
}

export type CreateRulePayload = Omit<AlertRule, 'id' | 'enabled' | 'created_at'>

// ── Rules ─────────────────────────────────────────────────────────────────────

export const listRules = (clusterId?: string): Promise<AlertRule[]> =>
  api.get<{ rules: AlertRule[] }>('/alerts/rules', {
    params: clusterId ? { cluster_id: clusterId } : {}
  }).then(r => r.data.rules ?? (Array.isArray(r.data) ? r.data : []))

export const createRule = (payload: CreateRulePayload): Promise<AlertRule> =>
  api.post<{ rule: AlertRule }>('/alerts/rules', payload).then(r => r.data.rule)

export const updateRule = (id: string, payload: CreateRulePayload & { enabled?: boolean }): Promise<AlertRule> =>
  api.put<{ rule: AlertRule }>(`/alerts/rules/${id}`, payload).then(r => r.data.rule)

export const deleteRule = (id: string): Promise<void> =>
  api.delete(`/alerts/rules/${id}`).then(() => undefined)

export const toggleRule = (id: string): Promise<AlertRule> =>
  api.patch<{ rule: AlertRule }>(`/alerts/rules/${id}/toggle`).then(r => r.data.rule)

// ── Events ────────────────────────────────────────────────────────────────────

export const listEvents = (status?: AlertStatus, limit = 100): Promise<AlertEvent[]> =>
  api.get<{ events: AlertEvent[] }>('/alerts/events', {
    params: { ...(status ? { status } : {}), limit }
  }).then(r => r.data.events ?? (Array.isArray(r.data) ? r.data : []))

export const countActiveAlerts = (): Promise<number> =>
  api.get<{ count: number }>('/alerts/events/count').then(r => r.data.count)

export const acknowledgeEvent = (id: string): Promise<void> =>
  api.delete(`/alerts/events/${id}`).then(() => undefined)
