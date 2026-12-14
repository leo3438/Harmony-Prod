import api from '../client'

export interface PveUser {
  userid:   string
  enable:   number
  comment?: string
  email?:   string
  groups?:  string
  expire?:  number
  tokens?:  PveToken[]
}

export interface PveToken {
  tokenid:  string
  comment?: string
  expire?:  number
  privsep?: number
}

export interface PveRole {
  roleid:    string
  privs?:    string
  special?:  number
}

export interface PveAclEntry {
  path:      string
  roleid:    string
  type:      'user' | 'group' | 'token'
  ugid:      string
  propagate: number
}

export interface PveGroup {
  groupid:  string
  comment?: string
  members?: string[]
}

export const listUsers = (clusterId: string): Promise<PveUser[]> =>
  api.get<{ users: PveUser[] }>(`/clusters/${clusterId}/access/users`)
     .then(r => r.data.users ?? [])

export const createUser = (
  clusterId: string,
  data: { userid: string; password?: string; comment?: string; enable?: boolean; groups?: string[] }
): Promise<void> =>
  api.post(`/clusters/${clusterId}/access/users`, data).then(() => undefined)

export const deleteUser = (clusterId: string, userid: string): Promise<void> =>
  api.delete(`/clusters/${clusterId}/access/users/${encodeURIComponent(userid)}`)
     .then(() => undefined)

export const changePassword = (
  clusterId: string, userid: string, password: string
): Promise<void> =>
  api.post(`/clusters/${clusterId}/access/users/${encodeURIComponent(userid)}/password`,
           { password })
     .then(() => undefined)

export const listRoles = (clusterId: string): Promise<PveRole[]> =>
  api.get<{ roles: PveRole[] }>(`/clusters/${clusterId}/access/roles`)
     .then(r => r.data.roles ?? [])

export const listAcl = (clusterId: string): Promise<PveAclEntry[]> =>
  api.get<{ acl: PveAclEntry[] }>(`/clusters/${clusterId}/access/acl`)
     .then(r => r.data.acl ?? [])

export const createToken = (
  clusterId: string, userid: string, tokenid: string,
  data: { comment?: string; expire?: number }
): Promise<{ value: string; info: PveToken }> =>
  api.post<{ token: { value: string; info: PveToken } }>(
    `/clusters/${clusterId}/access/users/${encodeURIComponent(userid)}/tokens/${tokenid}`,
    data
  ).then(r => r.data.token)

export const deleteToken = (
  clusterId: string, userid: string, tokenid: string
): Promise<void> =>
  api.delete(
    `/clusters/${clusterId}/access/users/${encodeURIComponent(userid)}/tokens/${tokenid}`
  ).then(() => undefined)
