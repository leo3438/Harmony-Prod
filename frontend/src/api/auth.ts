import api from './client'

export interface HarmonyUser {
  id: number
  username: string
  role: 'admin' | 'viewer' | 'client'
  client_id?: string
  created_at: string
  has_totp: boolean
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

export const listUsers = (): Promise<HarmonyUser[]> =>
  api.get<{ users: HarmonyUser[] }>('/auth/users').then(r => r.data.users)

export const createUser = (username: string, password: string, role: 'admin' | 'viewer' = 'viewer'): Promise<HarmonyUser> =>
  api.post<{ user: HarmonyUser }>('/auth/users', { username, password, role }).then(r => r.data.user)

export const deleteUser = (userId: number): Promise<void> =>
  api.delete(`/auth/users/${userId}`).then(() => undefined)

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

export const confirmTotp = (secret: string, code: string): Promise<{ success: boolean; error?: string }> =>
  api.post<{ success: boolean; error?: string }>('/auth/totp/confirm', { secret, code }).then(r => r.data)

export const disableTotp = (): Promise<{ success: boolean }> =>
  api.delete<{ success: boolean }>('/auth/totp/disable').then(r => r.data)

export const verifyTotp = (code: string): Promise<{ success: boolean }> =>
  api.post<{ success: boolean }>('/auth/totp/verify', { code }).then(r => r.data)
