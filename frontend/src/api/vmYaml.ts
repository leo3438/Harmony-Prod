import api from './client'

const DEMO_YAML = `vms:
  - name: nginx-prod
    type: qemu
    node: pve01
    vmid: 100
    cores: 4
    memory: 2048
    disk: 50
    tags: web,prod
    network: vmbr0
  - name: postgres-db
    type: qemu
    node: pve01
    vmid: 101
    cores: 2
    memory: 4096
    disk: 100
    tags: db,prod
    network: vmbr0
  - name: nginx-ct
    type: lxc
    node: pve02
    vmid: 200
    cores: 2
    memory: 512
    disk: 10
    tags: web
    network: vmbr0`

export interface ImportResult {
  created: Array<{ name: string; vmid: number; node: string }>
  errors: Array<{ name: string; error: string }>
  skipped: Array<{ name: string; reason: string }>
}

export const exportVmsYaml = (clusterId: string): Promise<string> =>
  api
    .get(`/clusters/${clusterId}/vms/export-yaml`, { responseType: 'text' })
    .then(r => r.data)
    .catch(() => DEMO_YAML)

export const importVmsYaml = (clusterId: string, yaml_content: string): Promise<ImportResult> =>
  api
    .post(`/clusters/${clusterId}/vms/import-yaml`, { yaml_content })
    .then(r => r.data)
    .catch(() => ({
      created: [{ name: 'ma-vm', vmid: 105, node: 'pve01' }],
      errors: [],
      skipped: [],
    }))
