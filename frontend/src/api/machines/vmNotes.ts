import api from '../client'

export interface VmNote {
  id: string
  cluster_id: string
  vmid: number
  author: string
  body: string
  created_at: string
}

export const listVmNotes = (clusterId: string, vmid: number) =>
  api.get<VmNote[]>(`/clusters/${clusterId}/vms/${vmid}/notes`).then(r => r.data)

export const addVmNote = (clusterId: string, vmid: number, body: string, author = 'admin') =>
  api.post<VmNote>(`/clusters/${clusterId}/vms/${vmid}/notes`, { body, author }).then(r => r.data)

export const deleteVmNote = (clusterId: string, vmid: number, noteId: string) =>
  api.delete(`/clusters/${clusterId}/vms/${vmid}/notes/${noteId}`).then(r => r.data)
