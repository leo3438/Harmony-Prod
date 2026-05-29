import api from './client'

export interface ArmonyUser {
  id: number
  username: string
  role: 'admin' | 'viewer'
  created_at: string
}

export interface LoginResponse {
  token: string
  user: ArmonyUser
}

export const login = (username: string, password: string, totpCode?: string): Promise<LoginResponse> =>
  api.post<LoginResponse>('/api/auth/login', { username, password, ...(totpCode ? { totp_code: totpCode } : {}) }).then(r => r.data)

export const logout = (): Promise<void> =>
  api.post('/api/auth/logout').then(() => undefined)

export const getMe = (): Promise<ArmonyUser> =>
  api.get<{ user: ArmonyUser }>('/api/auth/me').then(r => r.data.user)

export const listUsers = (): Promise<ArmonyUser[]> =>
  api.get<{ users: ArmonyUser[] }>('/api/auth/users').then(r => r.data.users)

export const createUser = (username: string, password: string, role: 'admin' | 'viewer' = 'viewer'): Promise<ArmonyUser> =>
  api.post<{ user: ArmonyUser }>('/api/auth/users', { username, password, role }).then(r => r.data.user)

export const deleteUser = (userId: number): Promise<void> =>
  api.delete(`/api/auth/users/${userId}`).then(() => undefined)

export const changeMyPassword = (currentPassword: string, newPassword: string): Promise<void> =>
  api.post('/api/auth/change-password', { current_password: currentPassword, new_password: newPassword })
     .then(() => undefined)

// ── TOTP 2FA ─────────────────────────────────────────────────────────────────

export interface TotpSetupData {
  secret: string
  qr_uri: string
  qr_image_b64: string | null
  qrcode_url: string
  has_totp: boolean
}

export const getTotpSetup = (): Promise<TotpSetupData> =>
  api.get<TotpSetupData>('/api/auth/totp/setup').then(r => r.data)

export const confirmTotp = (secret: string, code: string): Promise<{ success: boolean; error?: string }> =>
  api.post<{ success: boolean; error?: string }>('/api/auth/totp/confirm', { secret, code }).then(r => r.data)

export const disableTotp = (): Promise<{ success: boolean }> =>
  api.delete<{ success: boolean }>('/api/auth/totp/disable').then(r => r.data)

export const verifyTotp = (code: string): Promise<{ success: boolean }> =>
  api.post<{ success: boolean }>('/api/auth/totp/verify', { code }).then(r => r.data)
