import api from '../client'

/** What the import would do with one VM of the file */
export interface PlannedVm {
  name: string
  type: string
  node: string | null
  vmid: number | null
  /** Any problem stops the whole import */
  problems: string[]
  warnings: string[]
}

export interface ImportCheck { plan: PlannedVm[]; ready: boolean }

export interface ImportResult {
  results: Array<{ name: string; vmid: number; node: string; upid?: string; error?: string }>
}

export const exportVmsYaml = (clusterId: string): Promise<string> =>
  api
    .get(`/clusters/${clusterId}/vms/export-yaml`, { responseType: 'text' })
    .then(r => r.data)

/** Simulation: checks everything, creates nothing */
export const checkVmsYaml = (clusterId: string, yaml_content: string): Promise<ImportCheck> =>
  api
    .post(`/clusters/${clusterId}/vms/import-yaml/check`, { yaml_content }, { timeout: 60_000 })
    .then(r => r.data)

export const importVmsYaml = (clusterId: string, yaml_content: string): Promise<ImportResult> =>
  api
    .post(`/clusters/${clusterId}/vms/import-yaml`, { yaml_content }, { timeout: 120_000 })
    .then(r => r.data)
