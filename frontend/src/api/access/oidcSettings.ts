import api from '../client'
import type { LoginResponse } from './auth'

export interface OidcConfig {
  enabled: number
  provider_name: string
  client_id: string
  client_secret: string
  discovery_url: string
  redirect_uri: string
  button_label: string
  /** One address (name@domain) or domain (@domain) per line */
  allowed_emails: string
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

/** What the login page may know before anyone is logged in. */
export const getOidcStatus = (): Promise<{ enabled: boolean; button_label: string }> =>
  api.get('/auth/oidc/status').then(r => r.data)

/** Page to open to log in with SSO. */
export const oidcLoginUrl = () => `${api.defaults.baseURL}/auth/oidc/authorize`

/** Back from the SSO provider: a cookie set on the way gives the session. */
export const openOidcSession = (): Promise<LoginResponse> =>
  api.post<LoginResponse>('/auth/oidc/session').then(r => r.data)
