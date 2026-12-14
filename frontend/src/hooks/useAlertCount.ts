import { useEffect, useState } from 'react'
import { countActiveAlerts } from '../api/monitoring/alerts'

/** Alertes en cours, relues toutes les 30 s ; 0 tant qu'on ne sait pas */
export function useAlertCount() {
  const [count, setCount] = useState(0)
  useEffect(() => {
    const read = () => countActiveAlerts().then(setCount).catch(() => { /* le badge reste tel quel */ })
    read()
    const t = setInterval(read, 30000)
    return () => clearInterval(t)
  }, [])
  return count
}
