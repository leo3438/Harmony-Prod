import api from './client'

export interface Template {
  volid: string
  name: string
  size: number
  storage: string
  content_type: 'iso' | 'vztmpl'
}

export interface DeployTemplateParams {
  vmid: number
  name: string
  storage: string
  node: string
  template_volid: string
  memory?: number
  cores?: number
}

export const listTemplates = (clusterId: string, node: string): Promise<Template[]> =>
  api.get<Template[]>(`/clusters/${clusterId}/nodes/${node}/templates`).then(r => r.data)

export const deployTemplate = (
  clusterId: string,
  params: DeployTemplateParams,
): Promise<{ upid: string }> =>
  api
    .post<{ upid: string }>(`/clusters/${clusterId}/deploy`, params)
    .then(r => r.data)
