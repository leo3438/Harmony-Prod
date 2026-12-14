// ── Hypervisor type ───────────────────────────────────────────────────────────

export type HypervisorType = 'proxmox' | 'vmware' | 'libvirt' | 'xcpng' | 'hyperv' | 'docker' | 'aws'

// ── Cluster / Node ────────────────────────────────────────────────────────────

export interface Cluster {
  id: string
  name: string
  host: string
  status: 'connected' | 'disconnected' | 'error'
  /** Why the cluster does not answer */
  status_msg?: string
  node_count?: number
  vm_count?: number
  ct_count?: number
  type?: HypervisorType
}

export interface PveNode {
  node: string
  status: 'online' | 'offline' | 'unknown'
  cpu: number       // 0-1
  maxcpu: number
  mem: number       // bytes used
  maxmem: number
  disk: number
  maxdisk: number
  uptime: number    // seconds
}

// ── VM / Container ────────────────────────────────────────────────────────────

export type VmType = 'qemu' | 'lxc' | 'docker' | 'ec2' | 'vmware' | 'hyperv' | string
export type VmStatus = 'running' | 'stopped' | 'paused' | 'suspended'

export interface Vm {
  vmid: number
  name: string
  type: VmType
  status: VmStatus
  node: string
  cluster_id: string
  cpu: number         // 0-1
  maxcpu: number
  mem: number         // bytes
  maxmem: number
  disk: number
  maxdisk: number
  uptime: number
  tags?: string
  template?: boolean
}

// ── Topology ──────────────────────────────────────────────────────────────────

export type TopoKind = 'cluster' | 'node' | 'bridge' | 'bond' | 'sdn_vnet' | 'vm' | 'ct'

export interface TopoNode {
  id: string
  kind: TopoKind
  label: string
  parent_id?: string
  meta?: Record<string, unknown>
}

export interface TopoLink {
  source: string
  target: string
  kind?: string
}

export interface TopologyData {
  cluster: { id: string; name: string }
  nodes: TopoNode[]
  links: TopoLink[]
  counts: { nodes: number; bridges: number; vms: number; cts: number }
}

// ── Metrics ───────────────────────────────────────────────────────────────────

export interface MetricPoint {
  ts: number  // ms epoch
  v: number
}

export interface NodeMetrics {
  cpu: MetricPoint[]
  mem: MetricPoint[]
  netin: MetricPoint[]
  netout: MetricPoint[]
}

// ── Migration ─────────────────────────────────────────────────────────────────

export type MigrationStatus = 'pending' | 'running' | 'success' | 'error'

export interface MigrationJob {
  job_id: string
  status: MigrationStatus
  message: string
  progress: number       // 0-100
  created_at: string
  completed_at?: string
  dst_vmid?: number
  pve_task?: string
}

export interface PreflightCheck {
  name: string
  ok: boolean
  detail: string
}

export interface PreflightResult {
  ok: boolean
  checks: PreflightCheck[]
  suggested_dst_vmid?: number
}

export interface StorageInfo {
  storage: string
  type: string
  avail: number
  total: number
  content: string
  shared: boolean
}
