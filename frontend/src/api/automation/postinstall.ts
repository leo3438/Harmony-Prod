import api from '../client'

export interface PostInstallScript {
  id: string
  name: string
  content: string
  type: string
  created_at: string
}

export interface PostInstallJob {
  id: string
  cluster_id: string
  vmid: number
  status: string
  output: string
  error: string
  method: string
  script_name: string
  started_at: string
  finished_at?: string
}

export const listScripts = async (): Promise<PostInstallScript[]> => {
  const res = await api.get<{ scripts: PostInstallScript[] }>('/postinstall/scripts')
  return res.data.scripts ?? []
}

export const createScript = async (
  data: Omit<PostInstallScript, 'id' | 'created_at'>
): Promise<PostInstallScript> => {
  const res = await api.post<PostInstallScript>('/postinstall/scripts', data)
  return res.data
}

export const deleteScript = async (id: string): Promise<void> => {
  await api.delete(`/postinstall/scripts/${id}`)
}

export const runPostInstall = async (
  clusterId: string,
  vmType: string,
  vmid: number,
  params: object
): Promise<{ job_id: string }> => {
  const res = await api.post<{ job_id: string }>(
    `/clusters/${clusterId}/vms/${vmType}/${vmid}/postinstall/run`,
    params
  )
  return res.data
}

export const getJob = async (jobId: string): Promise<PostInstallJob> => {
  const res = await api.get<PostInstallJob>(`/postinstall/jobs/${jobId}`)
  return res.data
}

export const listJobs = async (
  clusterId: string,
  vmType: string,
  vmid: number
): Promise<PostInstallJob[]> => {
  const res = await api.get<{ jobs: PostInstallJob[] }>(
    `/clusters/${clusterId}/vms/${vmType}/${vmid}/postinstall/jobs`
  )
  return res.data.jobs ?? []
}

/** Latest runs on every VM, without their output (read it with getJob) */
export const jobHistory = async (clusterId?: string): Promise<PostInstallJob[]> => {
  const res = await api.get<{ jobs: PostInstallJob[] }>('/postinstall/jobs', { params: { cluster_id: clusterId || undefined } })
  return res.data.jobs
}
