import { create } from 'zustand'
import type { Cluster, Vm } from '../api/types'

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
  // Rempli par ClusterGate
  clusters: [],
  selectedCluster: null,
  vms: {},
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
