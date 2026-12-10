import api from './client'

export interface OidcConfig {
  enabled: number
  provider_name: string
  client_id: string
  client_secret: string
  discovery_url: string
  redirect_uri: string
  button_label: string
  discovery_urls?: Record<string, string>
}

export const getOidcConfig = (): Promise<OidcConfig> =>
  api.get('/auth/oidc/config').then(r => r.data)

export const saveOidcConfig = (cfg: Partial<OidcConfig>): Promise<OidcConfig> =>
  api.put('/auth/oidc/config', cfg).then(r => r.data)

export const testOidcConnection = (discovery_url: string): Promise<{ success: boolean; issuer?: string; error?: string }> =>
  api.post('/auth/oidc/test', { discovery_url }).then(r => r.data).catch(e => ({
    success: false,
    error: e?.response?.data?.error || 'Connexion impossible',
  }))

export const getOidcAuthorizeUrl = (): Promise<{ auth_url: string; state: string }> =>
  api.get('/auth/oidc/authorize').then(r => r.data)
