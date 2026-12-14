import type { HarmonyUser } from '../api/access/auth'

// Pages hidden from read-only accounts. The backend enforces the real rules
// (harmony/auth/roles.py); this only avoids showing pages that would be refused.
const ADMIN_PAGES = [
  '/users', '/accounts', '/api-keys', '/credentials', '/audit', '/oidc-settings', '/settings', '/clients',
  '/add-cluster', '/create-vm', '/notifications', '/event-webhooks', '/ansible', '/postinstall',
  '/terminal', '/multi-terminal', '/vnc', '/console', '/wireguard', '/zammad', '/rolling-update',
  '/process-monitor', '/log-aggregation', '/logs',
]

/** Page to open instead of `path` for this user (client portal), or null. */
export function redirectFor(user: HarmonyUser | null, path: string): string | null {
  if (!user) return null // authentication disabled
  if (user.role === 'client') return path === '/portal' ? null : '/portal'
  if (path === '/portal') return '/'
  return null
}

/** The page exists but is kept for admins: it shows a refusal, not a silent redirect */
export const adminOnly = (user: HarmonyUser | null, path: string) =>
  !!user && user.role !== 'admin' && user.role !== 'client' && ADMIN_PAGES.includes(path)

export const canOpen = (user: HarmonyUser | null, path: string) =>
  redirectFor(user, path) === null && !adminOnly(user, path)

/** Can start, stop or change things (read-only accounts cannot; null: authentication disabled) */
export const canChange = (user: HarmonyUser | null) => !user || user.role === 'admin'
