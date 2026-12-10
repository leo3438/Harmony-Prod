import { useEffect, useState } from 'react'
import { listSslCerts, getSlaOverview, getPatchStatus } from '../api/sysadmin'
import { useAppStore } from '../store/appStore'

export interface SysadminAlerts {
  sslExpired: number
  sslExpiring: number       // < 30 jours
  patchSecurity: number
  patchTotal: number
  slaLow: number            // uptime < 99%
  avgUptime: number
  loading: boolean
  /** Part of the data could not be read */
  incomplete: boolean
}

const EMPTY: SysadminAlerts = {
  sslExpired: 0, sslExpiring: 0,
  patchSecurity: 0, patchTotal: 0,
  slaLow: 0, avgUptime: 100,
  loading: true,
  incomplete: false,
}

function daysUntil(dateStr: string) {
  return Math.ceil((new Date(dateStr).getTime() - Date.now()) / 86400000)
}

let _cache: SysadminAlerts | null = null
let _cacheTs = 0
const CACHE_TTL = 60_000 // 1 min

export function useSysadminAlerts(): SysadminAlerts {
  const { clusters, selectedCluster } = useAppStore()
  const activeCluster = selectedCluster ?? clusters[0]?.id
  const [alerts, setAlerts] = useState<SysadminAlerts>(() =>
    _cache && Date.now() - _cacheTs < CACHE_TTL ? _cache : EMPTY
  )

  useEffect(() => {
    if (_cache && Date.now() - _cacheTs < CACHE_TTL) {
      setAlerts(_cache)
      return
    }
    let alive = true

    Promise.allSettled([
      listSslCerts(),
      getSlaOverview(activeCluster, 30),
      activeCluster ? getPatchStatus(activeCluster) : Promise.resolve({ nodes: [] }),
    ]).then(([sslRes, slaRes, patchRes]) => {
      if (!alive) return
      const certs = sslRes.status === 'fulfilled' ? sslRes.value : []
      const slaData = slaRes.status === 'fulfilled' ? slaRes.value : []
      const patchData = patchRes.status === 'fulfilled' ? patchRes.value : { nodes: [] }

      const sslExpired = certs.filter(c => daysUntil(c.expires_at) < 0).length
      const sslExpiring = certs.filter(c => { const d = daysUntil(c.expires_at); return d >= 0 && d < 30 }).length

      const nodes = patchData.nodes ?? []
      const patchSecurity = nodes.reduce((s, n) => s + n.packages.filter(p => p.severity === 'security').length, 0)
      const patchTotal = nodes.reduce((s, n) => s + n.packages.length, 0)

      const slaLow = slaData.filter(d => d.uptime_pct < 99).length
      const avgUptime = slaData.length
        ? slaData.reduce((s, d) => s + d.uptime_pct, 0) / slaData.length
        : 100

      const result: SysadminAlerts = {
        sslExpired, sslExpiring, patchSecurity, patchTotal,
        slaLow, avgUptime, loading: false,
        incomplete: [sslRes, slaRes, patchRes].some(r => r.status === 'rejected'),
      }
      _cache = result
      _cacheTs = Date.now()
      setAlerts(result)
    })

    return () => { alive = false }
  }, [activeCluster])

  return alerts
}
