import api from '../client'
export interface BackupFile { volid: string; vmid: number; ctime: number; size: number; notes?: string; storage: string; format?: string; node: string }
export async function listBackups(clusterId: string, node: string, storage?: string, vmid?: number): Promise<{ backups: BackupFile[]; errors: string[] }> {
  const r = await api.get(`/clusters/${clusterId}/nodes/${node}/backup-history`, { params: { storage, vmid } })
  return { backups: r.data.backups, errors: r.data.errors ?? [] }
}
