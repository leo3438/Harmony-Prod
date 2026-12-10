import api from './client'

export interface Backup {
  volid: string        // ex: "local:backup/vzdump-qemu-100-2024_01_15-02_00_01.zst"
  ctime: number        // Unix timestamp création
  size: number         // taille en octets
  format: string       // "pbs-vm", "vma.zst", "tar.zst", ...
  notes?: string
  vmid?: number
  _storage?: string    // annotée par l'API Harmony (storage source)
}

export interface BackupStorage {
  storage: string
  type: string         // "dir", "nfs", "pbs", ...
  used?: number
  avail?: number
  total?: number
  active: number
  enabled?: number
}

export interface CreateBackupParams {
  node: string
  storage: string
  compress?: 'zstd' | 'gzip' | 'lzo' | '0'
  mode?: 'snapshot' | 'suspend' | 'stop'
  notes?: string
  remove?: boolean
}

export interface RestoreBackupParams {
  node: string
  volid: string
  storage: string
  unique?: boolean
}

export const listBackupStorages = (
  clusterId: string,
  node: string
): Promise<BackupStorage[]> =>
  api.get<{ storages: BackupStorage[] }>(
    `/clusters/${clusterId}/nodes/${node}/backup-storages`
  ).then(r => r.data.storages ?? (Array.isArray(r.data) ? r.data : []))

export const listBackups = (
  clusterId: string,
  vmType: 'qemu' | 'lxc',
  vmid: number,
  node: string,
  storage?: string
): Promise<Backup[]> =>
  api.get<{ backups: Backup[] }>(
    `/clusters/${clusterId}/vms/${vmType}/${vmid}/backups`,
    { params: { node, ...(storage ? { storage } : {}) } }
  ).then(r => r.data.backups ?? (Array.isArray(r.data) ? r.data : []))

export const createBackup = (
  clusterId: string,
  vmType: 'qemu' | 'lxc',
  vmid: number,
  params: CreateBackupParams
): Promise<{ upid: string }> =>
  api.post(`/clusters/${clusterId}/vms/${vmType}/${vmid}/backups`, params)
     .then(r => r.data)

export const restoreBackup = (
  clusterId: string,
  vmType: 'qemu' | 'lxc',
  vmid: number,
  params: RestoreBackupParams
): Promise<{ upid: string }> =>
  api.post(`/clusters/${clusterId}/vms/${vmType}/${vmid}/backups/restore`, params)
     .then(r => r.data)

export const deleteBackup = (
  clusterId: string,
  node: string,
  volid: string
): Promise<{ upid: string }> =>
  api.delete(`/clusters/${clusterId}/nodes/${node}/backups/${volid}`)
     .then(r => r.data)
