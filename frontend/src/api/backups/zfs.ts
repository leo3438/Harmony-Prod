
export interface ZfsPool {
  name: string
  status: string
  size: number
  alloc: number
  free: number
  health: string
  vdevs?: Array<{ name: string; type: string; state: string; disks?: string[] }>
}
