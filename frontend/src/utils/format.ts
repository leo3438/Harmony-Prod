export function fmtBytes(bytes: number, decimals = 1): string {
  if (!bytes || bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(decimals))} ${sizes[i]}`
}

export function fmtPct(value: number, decimals = 1): string {
  return `${value.toFixed(decimals)}%`
}

export function fmtUptime(seconds: number): string {
  if (!seconds) return '—'
  const d = Math.floor(seconds / 86400)
  const h = Math.floor((seconds % 86400) / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  if (d > 0) return `${d}j ${h}h`
  if (h > 0) return `${h}h ${m}m`
  return `${m}m`
}

export function fmtCpu(cpu: number): string {
  return fmtPct(cpu * 100)
}

export function statusColor(status: string): string {
  switch (status) {
    case 'running':   return 'text-emerald-400'
    case 'stopped':   return 'text-gray-500'
    case 'paused':    return 'text-yellow-400'
    case 'suspended': return 'text-blue-400'
    case 'online':    return 'text-emerald-400'
    case 'offline':   return 'text-red-400'
    default:          return 'text-gray-500'
  }
}
