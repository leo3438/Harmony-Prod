/** Erreur hors des pages (menu, connexion) : écran autonome, sans la mise en page de l'appli */
export default function AppCrashed({ error }: { error: Error }) {
  return (
    <div className="flex items-center justify-center min-h-screen p-6" style={{ background: 'var(--bg)', color: 'var(--ink)' }}>
      <div className="flex flex-col" style={{ gap: 14, maxWidth: 520 }}>
        <h1 style={{ margin: 0, fontSize: 26, fontWeight: 600 }}>Harmony a rencontré une erreur</h1>
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55 }}>L'interface n'a pas pu s'afficher. Rechargez la page ; si l'erreur revient, signalez-la avec ce message :</p>
        <pre className="mono" style={{ margin: 0, padding: '10px 12px', fontSize: 13, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
          background: 'var(--surf)', border: '1px solid var(--line)', borderRadius: 4 }}>{error.message || String(error)}</pre>
        <div><button type="button" className="btn bp" onClick={() => window.location.reload()}>Recharger la page</button></div>
      </div>
    </div>
  )
}
