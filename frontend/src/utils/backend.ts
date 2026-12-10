/** Public address of the backend: the page's own, unless the API lives elsewhere. */
export function backendOrigin(apiBase: string = import.meta.env.VITE_API_BASE_URL ?? '/api'): string {
  return new URL(apiBase, window.location.origin).origin
}

const OLD_DEFAULT_REDIRECT = 'http://localhost:5000/api/auth/oidc/callback'

/** The saved SSO callback address, or the right default when none was ever chosen. */
export function oidcRedirectUri(saved?: string): string {
  if (saved && saved !== OLD_DEFAULT_REDIRECT) return saved
  return `${backendOrigin()}/api/auth/oidc/callback`
}
