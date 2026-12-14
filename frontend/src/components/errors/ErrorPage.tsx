import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Header } from '../layout/Header'

interface Props {
  title: string
  children: ReactNode
  /** Boutons propres à l'erreur, avant le retour à la vue d'ensemble */
  actions?: ReactNode
}

/** Page d'erreur dans la mise en page de l'appli : un titre, une explication, une issue */
export function ErrorPage({ title, children, actions }: Props) {
  return (
    <div className="flex flex-col">
      <Header title={title} clusterPicker={false} />
      <div className="px-4 md:px-6 pt-4 pb-16 flex flex-col" style={{ gap: 20, maxWidth: 640 }}>
        <div className="flex flex-col" style={{ gap: 10, fontSize: 15, lineHeight: 1.55, color: 'var(--ink)' }}>{children}</div>
        <div className="flex flex-wrap" style={{ gap: 8 }}>
          {actions}
          <Link to="/" className={actions ? 'btn' : 'btn bp'}>Vue d'ensemble</Link>
          <Link to="/pages" className="btn">Toutes les pages</Link>
        </div>
      </div>
    </div>
  )
}
