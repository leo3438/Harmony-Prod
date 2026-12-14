import type { HarmonyUser } from '../api/access/auth'

// Pages hidden from read-only accounts. The backend enforces the real rules
// (harmony/auth/roles.py); this only avoids showing pages that would be refused.
const ADMIN_PAGES = [
  '/users', '/accounts', '/api-keys', '/credentials', '/audit', '/oidc-settings', '/settings', '/clients',
  '/add-cluster', '/create-vm', '/notifications', '/event-webhooks', '/ansible', '/postinstall',
  '/terminal', '/multi-terminal', '/vnc', '/console', '/wireguard', '/zammad', '/rolling-update',
]

/** Page to show instead of `path` for this user, or null when access is fine. */
export function redirectFor(user: HarmonyUser | null, path: string): string | null {
  if (!user) return null // authentication disabled
  if (user.role === 'client') return path === '/portal' ? null : '/portal'
  if (path === '/portal') return '/'
  return user.role !== 'admin' && ADMIN_PAGES.includes(path) ? '/' : null
}

export const canOpen = (user: HarmonyUser | null, path: string) => redirectFor(user, path) === null

/** Can start, stop or change things (read-only accounts cannot; null: authentication disabled) */
export const canChange = (user: HarmonyUser | null) => !user || user.role === 'admin'
