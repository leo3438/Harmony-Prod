import { useEffect, useState, useCallback } from 'react'
import { getClusters } from '../api/clusters'
import { useAppStore } from '../store/appStore'

export function useClusters() {
  const clusters = useAppStore(s => s.clusters)
  const setClusters = useAppStore(s => s.setClusters)
  const addToast = useAppStore(s => s.addToast)
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setClusters(await getClusters())
    } catch {
      addToast('Impossible de rafraîchir les clusters', 'error')
    } finally {
      setLoading(false)
    }
  }, [addToast, setClusters])

  useEffect(() => { load() }, [load])

  return { clusters, loading, reload: load }
}
