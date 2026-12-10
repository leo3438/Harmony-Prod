import api from './client'

export interface ImportResult {
  created: Array<{ name: string; vmid: number; node: string }>
  errors: Array<{ name: string; error: string }>
  skipped: Array<{ name: string; reason: string }>
}

export const exportVmsYaml = (clusterId: string): Promise<string> =>
  api
    .get(`/clusters/${clusterId}/vms/export-yaml`, { responseType: 'text' })
    .then(r => r.data)

export const importVmsYaml = (clusterId: string, yaml_content: string): Promise<ImportResult> =>
  api
    .post(`/clusters/${clusterId}/vms/import-yaml`, { yaml_content })
    .then(r => r.data)
