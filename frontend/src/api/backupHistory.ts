import api from './client'
export interface BackupFile { volid: string; vmid: number; ctime: number; size: number; notes?: string; storage: string; format?: string; node: string }
export async function listBackups(clusterId: string, node: string, storage?: string, vmid?: number): Promise<{backups: BackupFile[]}> {
  const r = await api.get(`/api/clusters/${clusterId}/nodes/${node}/backup-history`, { params: { storage, vmid } })
  return r.data
}
export async function restoreBackup(clusterId: string, node: string, payload: { vmid: number; storage: string; volid: string; vm_type: string; target_vmid?: number }): Promise<{upid: string}> {
  const r = await api.post(`/api/clusters/${clusterId}/nodes/${node}/backup-history/restore`, payload)
  return r.data
}
