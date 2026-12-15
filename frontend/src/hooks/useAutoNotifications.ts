/**
 * Surveillance automatique en arrière-plan.
 * Vérifie toutes les 5 min : SSL expirants, mises à jour, SLA dégradé.
 * Affiche des toasts Harmony sans intervention de l'admin.
 */
import { useEffect, useRef, useCallback } from 'react'
import { useAppStore } from '../store/appStore'
import { listSslCerts, getSlaOverview, getPatchStatus } from '../api/nodes/sysadmin'

const INTERVAL_MS = 5 * 60 * 1000   // 5 minutes
const STORAGE_KEY  = 'harmony-notif-last'

function daysUntil(d: string) {
  return Math.ceil((new Date(d).getTime() - Date.now()) / 86400000)
}

export function useAutoNotifications() {
  const { clusters, selectedCluster, addToast } = useAppStore()
  const activeCluster = selectedCluster ?? clusters[0]?.id
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const check = useCallback(async () => {
    // Anti-spam : ne refaire les checks que si > 5 min depuis le dernier
    const last = Number(localStorage.getItem(STORAGE_KEY) ?? 0)
    if (Date.now() - last < INTERVAL_MS - 5000) return
    localStorage.setItem(STORAGE_KEY, String(Date.now()))

    const [sslRes, slaRes, patchRes] = await Promise.allSettled([
      listSslCerts(),
      getSlaOverview(activeCluster, 7),
      activeCluster ? getPatchStatus(activeCluster) : Promise.resolve({ nodes: [] }),
    ])

    // SSL
    if (sslRes.status === 'fulfilled') {
      const expired  = sslRes.value.filter(c => daysUntil(c.expires_at) < 0)
      const critical = sslRes.value.filter(c => { const d = daysUntil(c.expires_at); return d >= 0 && d < 14 })
      const soon     = sslRes.value.filter(c => { const d = daysUntil(c.expires_at); return d >= 14 && d < 30 })
      if (expired.length)  addToast(`${expired.length} certificat${expired.length > 1 ? 's' : ''} SSL expiré${expired.length > 1 ? 's' : ''}`, 'error')
      else if (critical.length) addToast(`${critical.length} certificat${critical.length > 1 ? 's' : ''} SSL expire${critical.length > 1 ? 'nt' : ''} dans moins de 14 jours`, 'warning')
      else if (soon.length) addToast(`${soon.length} certificat${soon.length > 1 ? 's' : ''} SSL expire${soon.length > 1 ? 'nt' : ''} dans moins de 30 jours`, 'info')
    }

    // Mises à jour
    if (patchRes.status === 'fulfilled') {
      const nodes = patchRes.value.nodes ?? []
      const count = nodes.reduce((s, n) => s + n.packages.length, 0)
      if (count > 0) addToast(`${count} mise${count > 1 ? 's' : ''} à jour à installer sur les nœuds`, 'info')
    }

    // SLA
    if (slaRes.status === 'fulfilled') {
      const low = slaRes.value.filter(d => d.uptime_pct < 99)
      if (low.length) addToast(`${low.length} machine${low.length > 1 ? 's' : ''} sous 99 % de disponibilité sur 7 jours`, 'warning')
    }
  }, [activeCluster, addToast])

  useEffect(() => {
    // Premier check après 10s (laisser l'app charger)
    const initTimer = setTimeout(check, 10_000)
    timerRef.current = setInterval(check, INTERVAL_MS)
    return () => {
      clearTimeout(initTimer)
      if (timerRef.current) clearInterval(timerRef.current)
    }
  }, [activeCluster, check])
}
