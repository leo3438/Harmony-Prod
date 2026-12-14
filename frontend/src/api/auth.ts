import api from './client'

export interface HarmonyUser {
  id: string
  username: string
  role: 'admin' | 'viewer' | 'client'
  client_id?: string
  created_at: string
  has_totp: boolean
  email?: string
  display_name?: string
  /** Account managed by SSO or LDAP: its name and password come from there. Only in /auth/me */
  external?: boolean
  /** Logs in through SSO or LDAP: no password here. Only in the list of accounts */
  sso?: boolean
  ldap?: boolean
}

export interface LoginResponse {
  token: string
  user: HarmonyUser
}

export const login = (username: string, password: string, totpCode?: string): Promise<LoginResponse> =>
  api.post<LoginResponse>('/auth/login', { username, password, ...(totpCode ? { totp_code: totpCode } : {}) }).then(r => r.data)

export const logout = (): Promise<void> =>
  api.post('/auth/logout').then(() => undefined)

export const getMe = (): Promise<HarmonyUser> =>
  api.get<{ user: HarmonyUser }>('/auth/me').then(r => r.data.user)

export interface Profile { username: string; display_name: string; email: string }

export const updateMe = (profile: Profile): Promise<HarmonyUser> =>
  api.patch<{ user: HarmonyUser }>('/auth/me', profile).then(r => r.data.user)

export const createAccount = (username: string, password: string, role: 'admin' | 'viewer'): Promise<HarmonyUser> =>
  api.post<HarmonyUser>('/auth/users', { username, password, role }).then(r => r.data)

export const setAccountRole = (id: string, role: 'admin' | 'viewer'): Promise<HarmonyUser> =>
  api.patch<HarmonyUser>(`/auth/users/${id}`, { role }).then(r => r.data)

export const setAccountPassword = (id: string, password: string): Promise<void> =>
  api.post(`/auth/users/${id}/password`, { password }).then(() => undefined)

export const resetAccountTotp = (id: string): Promise<void> =>
  api.delete(`/auth/users/${id}/totp`).then(() => undefined)

export const deleteAccount = (id: string): Promise<void> =>
  api.delete(`/auth/users/${id}`).then(() => undefined)

/** Closes every session of the account; the answer holds the new one. */
export const changeMyPassword = (currentPassword: string, newPassword: string): Promise<LoginResponse> =>
  api.post<LoginResponse>('/auth/change-password', { current_password: currentPassword, new_password: newPassword })
     .then(r => r.data)

// ── TOTP 2FA ─────────────────────────────────────────────────────────────────

export interface TotpSetupData {
  secret: string
  qr_uri: string
  qr_image_b64: string
  has_totp: boolean
}

export const getTotpSetup = (): Promise<TotpSetupData> =>
  api.get<TotpSetupData>('/auth/totp/setup').then(r => r.data)

export const confirmTotp = (secret: string, code: string, password: string): Promise<{ success: boolean; error?: string }> =>
  api.post<{ success: boolean; error?: string }>('/auth/totp/confirm', { secret, code, password }).then(r => r.data)

export const disableTotp = (password: string): Promise<{ success: boolean }> =>
  api.post<{ success: boolean }>('/auth/totp/disable', { password }).then(r => r.data)
