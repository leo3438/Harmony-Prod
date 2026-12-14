import { useState, useEffect } from 'react'
import { listPlugins } from '../api/automation/plugins'
import type { Plugin } from '../api/automation/plugins'

export function usePlugins() {
  const [plugins, setPlugins] = useState<Plugin[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    listPlugins().then(p => setPlugins(p)).catch(() => {}).finally(() => setLoading(false))
  }, [])

  const isEnabled = (id: string) => {
    if (plugins.length === 0) return true  // Par défaut true si plugins pas encore chargés
    return plugins.find(p => p.id === id)?.enabled ?? true
  }

  return { plugins, loading, isEnabled }
}
