import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { getClusters } from '../../api/clusters'
import { useAppStore } from '../../store/appStore'

/**
 * Shows the pages once the clusters are known: many pick the first one when they
 * open. A failure is announced, never hidden behind made-up clusters.
 */
export function ClusterGate({ children }: { children: React.ReactNode }) {
  const setClusters = useAppStore(s => s.setClusters)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')

  const load = useCallback(() => {
    setState('loading')
    getClusters()
      .then(data => { setClusters(data); setState('ready') })
      .catch(() => { setClusters([]); setState('failed') })
  }, [setClusters])

  useEffect(() => { load() }, [load])

  if (state === 'ready') return <>{children}</>
  if (state === 'loading') {
    return (
      <div className="flex items-center justify-center h-full text-gray-500" aria-label="Chargement">
        <Loader2 size={28} className="animate-spin" />
      </div>
    )
  }
  return (
    <div className="flex flex-col items-center justify-center h-full gap-4 text-center p-6">
      <p className="text-white font-semibold">Impossible de charger les clusters</p>
      <p className="text-sm text-gray-400">Le serveur Harmony ne répond pas, ou un cluster met trop de temps à répondre.</p>
      <div className="flex gap-3">
        <button onClick={load} className="btn-primary px-4 py-2 rounded-lg text-sm">Réessayer</button>
        <button onClick={() => setState('ready')} className="px-4 py-2 rounded-lg text-sm text-gray-300" style={{ border: '1px solid #2a2a4a' }}>
          Continuer sans les clusters
        </button>
      </div>
    </div>
  )
}
