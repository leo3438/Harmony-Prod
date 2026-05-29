import { Navigate, useLocation } from 'react-router-dom'
import { useAuthStore } from '../../store/authStore'

const AUTH_ENABLED = import.meta.env.VITE_AUTH_ENABLED === 'true'

interface Props {
  children: React.ReactNode
}

export function AuthGuard({ children }: Props) {
  const location = useLocation()
  const token    = useAuthStore(s => s.token)

  // Si l'auth n'est pas activée côté env, laisser passer
  if (!AUTH_ENABLED) return <>{children}</>

  if (!token) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  return <>{children}</>
}
