import { useLocation } from 'react-router-dom'
import { ErrorPage } from '../../components/errors/ErrorPage'
import { shortcutLabel } from '../../utils/shortcut'

/** Adresse qui ne correspond à aucune page */
export default function NotFound() {
  const { pathname } = useLocation()
  return (
    <ErrorPage title="Page introuvable">
      <p>Aucune page d'Harmony ne se trouve à l'adresse <code className="font-mono">{pathname}</code>.
        Le lien est peut-être ancien, ou l'adresse a été mal recopiée.</p>
      <p style={{ color: 'var(--mut)' }}>Pour retrouver une page par son nom, utilisez la recherche ({shortcutLabel()}).</p>
    </ErrorPage>
  )
}
