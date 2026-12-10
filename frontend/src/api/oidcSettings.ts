import api from './client'
import { oidcRedirectUri } from '../utils/backend'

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
  api.get('/auth/oidc/config').then(r => r.data).catch(() => ({
    enabled: 0,
    provider_name: 'custom',
    client_id: '',
    client_secret: '',
    discovery_url: '',
    redirect_uri: oidcRedirectUri(),
    button_label: 'Se connecter avec SSO',
    discovery_urls: {
      google: 'https://accounts.google.com/.well-known/openid-configuration',
      keycloak: 'https://{host}/realms/{realm}/.well-known/openid-configuration',
      authentik: 'https://{host}/application/o/{slug}/.well-known/openid-configuration',
    },
  }))

export const saveOidcConfig = (cfg: Partial<OidcConfig>): Promise<OidcConfig> =>
  api.put('/auth/oidc/config', cfg).then(r => r.data)

export const testOidcConnection = (discovery_url: string): Promise<{ success: boolean; issuer?: string; error?: string }> =>
  api.post('/auth/oidc/test', { discovery_url }).then(r => r.data).catch(e => ({
    success: false,
    error: e?.response?.data?.error || 'Connexion impossible',
  }))

export const getOidcAuthorizeUrl = (): Promise<{ auth_url: string; state: string }> =>
  api.get('/auth/oidc/authorize').then(r => r.data)
