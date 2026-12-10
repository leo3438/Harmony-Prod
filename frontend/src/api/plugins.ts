import api from './client'

export interface PluginSettingsField {
  key: string
  label: string
  type: 'string' | 'secret' | 'boolean' | 'number'
  required?: boolean
  default?: string | boolean | number
  placeholder?: string
}

export interface Plugin {
  id: string
  name: string
  version: string
  category: string
  description: string
  icon: string
  color: string
  enabled: boolean
  available: boolean
  missing_deps: string[]
  settings_schema: PluginSettingsField[]
  settings: Record<string, unknown>
  hooks: string[]
}

export const listPlugins = (): Promise<Plugin[]> =>
  api.get<Plugin[]>('/plugins').then(r => r.data)

export const enablePlugin = (id: string): Promise<void> =>
  api.post(`/plugins/${id}/enable`).then(() => undefined)

export const disablePlugin = (id: string): Promise<void> =>
  api.post(`/plugins/${id}/disable`).then(() => undefined)

export const getPluginSettings = (id: string): Promise<Record<string, unknown>> =>
  api.get(`/plugins/${id}/settings`).then(r => r.data)

export const savePluginSettings = (id: string, settings: Record<string, unknown>): Promise<void> =>
  api.put(`/plugins/${id}/settings`, settings).then(() => undefined)

// Rétrocompatibilité pour l'ancienne interface PluginInfo (hyperviseurs)
export interface PluginInfo { id: string; name: string; description: string; package: string; status: 'installed' | 'not_installed' | 'checking' }
export async function checkPlugin(id: string): Promise<{ status: string; version?: string }> {
  const r = await api.post(`/plugins/${id}/check`)
  return r.data
}
