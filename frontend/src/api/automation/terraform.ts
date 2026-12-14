import api from '../client'

export const exportTerraform = (clusterId: string, format: 'hcl' | 'json' = 'hcl'): Promise<string> =>
  api
    .get(`/clusters/${clusterId}/terraform/export`, { params: { format }, responseType: 'text' })
    .then(r => r.data)

export const getTerraformStats = (
  clusterId: string
): Promise<{ vm_count: number; lxc_count: number; nodes: string[] }> =>
  api
    .get(`/clusters/${clusterId}/terraform/stats`)
    .then(r => r.data)
