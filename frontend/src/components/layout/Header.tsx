import type { ReactNode } from 'react'
import { useAppStore } from '../../store/appStore'

interface Props {
  title: string
  subtitle?: ReactNode
  onRefresh?: () => void
  loading?: boolean
  /** Boutons de la page, à droite du titre */
  actions?: ReactNode
  /** Texte discret avant le choix du cluster (« Actualisé il y a 4 s ») ; caché sur téléphone */
  note?: ReactNode
  /** Montrer le choix du cluster (par défaut : oui s'il y en a plusieurs) ; caché sur téléphone */
  clusterPicker?: boolean
}

/** Ligne de titre d'une page, comme la maquette */
export function Header({ title, subtitle, onRefresh, loading, actions, note, clusterPicker }: Props) {
  const { clusters, selectedCluster, setSelectedCluster } = useAppStore()
  const showPicker = clusterPicker ?? clusters.length > 1

  return (
    <header className="flex flex-wrap items-center px-4 pt-5 md:px-6 md:pt-8" style={{ gap: '12px 16px' }}>
      <div className="flex flex-wrap items-baseline min-w-0" style={{ gap: '4px 16px', flexGrow: 1 }}>
        <h1 className="text-[22px] md:text-[26px]" style={{ margin: 0, fontWeight: 600, color: 'var(--ink)' }}>{title}</h1>
        {subtitle && <span style={{ fontSize: 15, color: 'var(--mut)' }}>{subtitle}</span>}
      </div>

      {note && <span className="hidden md:inline" style={{ fontSize: 13, color: 'var(--mut)' }}>{note}</span>}
      {showPicker && (
        <label className="hidden md:flex items-center" style={{ gap: 8, fontSize: 14, color: 'var(--mut)' }}>
          Cluster
          <select className="field" style={{ padding: '0 8px' }} value={selectedCluster ?? ''}
            onChange={e => setSelectedCluster(e.target.value || null)}>
            <option value="">Tous</option>
            {clusters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      )}

      {onRefresh && (
        <button type="button" className="btn" onClick={onRefresh} disabled={loading}>
          {loading && <span className="spin" aria-hidden="true" />}
          {loading ? 'Lecture en cours' : 'Actualiser'}
        </button>
      )}
      {actions}
    </header>
  )
}
