import api from './client'
export interface BulkVm { vmid: number; node: string; type: 'qemu'|'lxc' }
export interface BulkActionPayload {
  action: 'start'|'stop'|'shutdown'|'reboot'|'snapshot'
  vms: BulkVm[]
  snap_name?: string
}
export interface BulkResult { vmid: number; ok: boolean; upid?: string; error?: string }
export async function bulkAction(clusterId: string, payload: BulkActionPayload): Promise<{results: BulkResult[]}> {
  const r = await api.post(`/api/clusters/${clusterId}/vms/bulk-action`, payload)
  return r.data
}
