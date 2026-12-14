import { ErrorPage } from './ErrorPage'

/** Une page a planté pendant son affichage : on le dit, avec le message pour le signaler */
export default function Crashed({ error }: { error: Error }) {
  return (
    <ErrorPage title="Cette page a rencontré une erreur"
      actions={<button type="button" className="btn bp" onClick={() => window.location.reload()}>Recharger la page</button>}>
      <p>Harmony n'a pas pu afficher cette page. Le reste de l'appli fonctionne : le menu reste utilisable.</p>
      <p style={{ color: 'var(--mut)' }}>Si l'erreur revient après un rechargement, signalez-la avec ce message :</p>
      <pre className="mono" style={{ margin: 0, padding: '10px 12px', fontSize: 13, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
        background: 'var(--surf)', border: '1px solid var(--line)', borderRadius: 4 }}>{error.message || String(error)}</pre>
    </ErrorPage>
  )
}
