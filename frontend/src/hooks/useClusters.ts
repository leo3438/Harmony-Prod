import { useEffect } from 'react'
import { getClusters } from '../api/clusters'
import { useAppStore, DEMO_CLUSTERS } from '../store/appStore'

export function useClusters() {
  const { clusters, setClusters } = useAppStore()

  const load = async () => {
    try {
      const data = await getClusters()
      if (data?.length) setClusters(data)
    } catch {
      // Backend absent — les DEMO_CLUSTERS du store sont déjà affichés
    }
  }

  useEffect(() => { load() }, [])

  return { clusters, loading: false, error: null, reload: load }
}
