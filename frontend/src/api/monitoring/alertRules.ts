import api from '../client'

export interface AlertRule {
  id: string
  name: string
  metric: 'cpu' | 'memory' | 'disk'
  operator: 'gt' | 'lt'
  threshold: number
  scope: 'vm' | 'node' | 'cluster'
  target: string
  cluster_id: string
  enabled: boolean | number
  created_at: string
}

export interface TriggeredAlert {
  rule: AlertRule
  current_value: number
  vm_name: string
}

export interface EvaluateResult {
  triggered: TriggeredAlert[]
  evaluated: number
  vms_checked?: number
  error?: string
}

export const listAlertRules = () =>
  api.get<AlertRule[]>('/alert-rules').then(r => r.data)

export const createAlertRule = (data: Partial<AlertRule>) =>
  api.post<AlertRule>('/alert-rules', data).then(r => r.data)

export const updateAlertRule = (id: string, data: Partial<AlertRule>) =>
  api.put<AlertRule>(`/alert-rules/${id}`, data).then(r => r.data)

export const deleteAlertRule = (id: string) =>
  api.delete(`/alert-rules/${id}`).then(r => r.data)

export const evaluateAlertRules = (clusterId?: string) =>
  api.post<EvaluateResult>('/alert-rules/evaluate', {}, { params: { cluster_id: clusterId } }).then(r => r.data)
