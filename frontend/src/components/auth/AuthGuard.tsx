import { Navigate, useLocation } from 'react-router-dom'
import { AUTH_ENABLED, useAuthStore } from '../../store/authStore'
import { redirectFor } from '../../store/roles'

interface Props {
  children: React.ReactNode
}

export function AuthGuard({ children }: Props) {
  const location = useLocation()
  const user = useAuthStore(s => s.user)

  if (!AUTH_ENABLED) return <>{children}</>

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  const target = redirectFor(user, location.pathname.replace(/\/+$/, '') || '/')
  if (target) return <Navigate to={target} replace />

  return <>{children}</>
}
