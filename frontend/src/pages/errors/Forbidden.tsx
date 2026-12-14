import { ErrorPage } from '../../components/errors/ErrorPage'

/** Page réservée aux admins, ouverte par un autre compte */
export default function Forbidden() {
  return (
    <ErrorPage title="Accès réservé">
      <p>Cette page est réservée aux comptes administrateurs. Votre compte peut consulter Harmony, mais pas le modifier.</p>
      <p style={{ color: 'var(--mut)' }}>Pour obtenir ce droit, demandez à un administrateur de changer votre rôle dans « Comptes Harmony ».</p>
    </ErrorPage>
  )
}
