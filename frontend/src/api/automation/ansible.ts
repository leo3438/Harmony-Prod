import api from '../client'
export interface Playbook { id: string; name: string; content: string; created_at: string }
export interface AnsibleJob { id: string; playbook_id: string; hosts: string; status: 'running'|'success'|'failed'|'error'; output: string; created_at: string; updated_at: string }
export async function listPlaybooks(): Promise<{playbooks: Playbook[]}> {
  const r = await api.get('/ansible/playbooks')
  return r.data
}
export async function savePlaybook(payload: { name: string; content: string }): Promise<{id: string}> {
  const r = await api.post('/ansible/playbooks', payload)
  return r.data
}
export async function deletePlaybook(id: string): Promise<unknown> {
  const r = await api.delete(`/ansible/playbooks/${id}`)
  return r.data
}
export async function runPlaybook(payload: { playbook_id: string; hosts: string; credential_id: string; extra_vars?: Record<string,unknown> }): Promise<{job_id: string}> {
  const r = await api.post('/ansible/run', payload)
  return r.data
}
export async function listJobs(): Promise<{jobs: AnsibleJob[]}> {
  const r = await api.get('/ansible/jobs')
  return r.data
}
export async function getJob(id: string): Promise<{job: AnsibleJob}> {
  const r = await api.get(`/ansible/jobs/${id}`)
  return r.data
}
