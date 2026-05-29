import { create } from 'zustand'
import type { Cluster, Vm } from '../api/types'
import { DEMO_VMS } from '../data/demo'

// Données démo affichées immédiatement (remplacées dès que le backend répond)
export const DEMO_CLUSTERS: Cluster[] = [
  { id: 'pve-prod',   name: 'Production',    host: '192.168.1.10', status: 'connected',    node_count: 3, vm_count: 18, ct_count: 7, type: 'proxmox' },
  { id: 'pve-dev',    name: 'Développement', host: '192.168.1.20', status: 'connected',    node_count: 1, vm_count: 4,  ct_count: 2, type: 'proxmox' },
  { id: 'pve-backup', name: 'Backup / DR',   host: '192.168.1.30', status: 'disconnected', node_count: 2, vm_count: 0,  ct_count: 0, type: 'proxmox' },
]

export type ToastType = 'success' | 'error' | 'info' | 'warning'

export interface Toast {
  id: string
  message: string
  type: ToastType
}

interface AppState {
  clusters: Cluster[]
  selectedCluster: string | null
  vms: Record<string, Vm[]>
  sidebarOpen: boolean
  toasts: Toast[]
  commandPaletteOpen: boolean

  setClusters: (clusters: Cluster[]) => void
  setSelectedCluster: (id: string | null) => void
  setVms: (clusterId: string, vms: Vm[]) => void
  toggleSidebar: () => void
  addToast: (message: string, type?: ToastType) => void
  removeToast: (id: string) => void
  setCommandPaletteOpen: (open: boolean) => void
}

export const useAppStore = create<AppState>((set) => ({
  clusters: DEMO_CLUSTERS,
  selectedCluster: null,
  // VMs démo pré-chargées, remplacées par les vraies données dès que le backend répond
  vms: DEMO_VMS.reduce<Record<string, Vm[]>>((acc, v) => {
    if (!acc[v.cluster_id]) acc[v.cluster_id] = []
    acc[v.cluster_id].push(v)
    return acc
  }, {}),
  sidebarOpen: true,
  toasts: [],
  commandPaletteOpen: false,

  setClusters: (clusters) => set({ clusters }),
  setSelectedCluster: (id) => set({ selectedCluster: id }),
  setVms: (clusterId, vms) =>
    set((s) => ({ vms: { ...s.vms, [clusterId]: vms } })),
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),

  addToast: (message, type = 'info') =>
    set((s) => ({
      toasts: [...s.toasts, { id: `${Date.now()}-${Math.random()}`, message, type }],
    })),

  removeToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter(t => t.id !== id) })),

  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
}))
