import api from './client'

export interface VmMigration {
  vmid: number
  vmtype: string
  from_node: string
  to_node: string
  status: string
}

export interface MaintenanceSession {
  id: string
  cluster_id: string
  node: string
  status: string
  target_nodes: string[]
  vm_migrations: VmMigration[]
  reason: string
  started_at: string
  ended_at?: string
  created_at?: string
}

export async function getMaintenanceStatus(clusterId: string, node: string): Promise<MaintenanceSession | null> {
  try {
    const r = await api.get(`/clusters/${clusterId}/nodes/${node}/maintenance`)
    return r.data ?? null
  } catch {
    return null
  }
}

export async function startMaintenance(
  clusterId: string, node: string,
  params: { reason: string; target_nodes: string[] }
): Promise<{ session_id: string }> {
  const r = await api.post(`/clusters/${clusterId}/nodes/${node}/maintenance/start`, params)
  return r.data
}

export async function getMaintenanceProgress(
  clusterId: string, node: string, sessionId: string
): Promise<MaintenanceSession> {
  const r = await api.get(`/clusters/${clusterId}/nodes/${node}/maintenance/${sessionId}/status`)
  return r.data
}

export async function endMaintenance(
  clusterId: string, node: string, sessionId: string, migrateBack = false
): Promise<void> {
  await api.post(`/clusters/${clusterId}/nodes/${node}/maintenance/${sessionId}/end`, { migrate_back: migrateBack })
}

export async function listMaintenanceSessions(clusterId: string): Promise<MaintenanceSession[]> {
  try {
    const r = await api.get(`/clusters/${clusterId}/maintenance/sessions`)
    return r.data
  } catch {
    return []
  }
}
