import api from '../client'

export interface ReportConfig {
  id: string
  client_id: string
  name: string
  frequency: 'daily' | 'weekly' | 'monthly'
  send_email: boolean
  email: string
  include_vms: boolean
  include_costs: boolean
  enabled: boolean
  last_run: string | null
  created_at: string
}

export interface ReportHistory {
  id: string
  config_id: string
  client_id: string
  client_name: string
  generated_at: string
  format: string
  sent_email: boolean
}

export interface SmtpConfig {
  host: string
  port: number
  username: string
  use_tls: boolean
  from_addr: string
}

export const listReports = (clientId: string) =>
  api.get<ReportConfig[]>(`/clients/${clientId}/reports`).then(r => r.data)

export const createReport = (clientId: string, data: Partial<ReportConfig>) =>
  api.post<ReportConfig>(`/clients/${clientId}/reports`, data).then(r => r.data)

export const updateReport = (clientId: string, reportId: string, data: Partial<ReportConfig>) =>
  api.put<ReportConfig>(`/clients/${clientId}/reports/${reportId}`, data).then(r => r.data)

export const deleteReport = (clientId: string, reportId: string) =>
  api.delete(`/clients/${clientId}/reports/${reportId}`).then(r => r.data)

export const runReport = (clientId: string, reportId: string) =>
  api.post<{ status: string; report_id: string }>(`/clients/${clientId}/reports/${reportId}/run`).then(r => r.data)

export const getReportHistory = (clientId: string) =>
  api.get<ReportHistory[]>(`/clients/${clientId}/reports/history`).then(r => r.data)

export const downloadReportUrl = (histId: string) => `/api/reports/history/${histId}/download`

export const getSmtpConfig = () =>
  api.get<SmtpConfig>('/smtp').then(r => r.data)

export const saveSmtpConfig = (data: Partial<SmtpConfig> & { password?: string }) =>
  api.post('/smtp', data).then(r => r.data)

export const testSmtp = (to: string) =>
  api.post('/smtp/test', { to }).then(r => r.data)
