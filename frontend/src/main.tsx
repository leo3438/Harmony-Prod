import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { ErrorBoundary } from './components/layout/ErrorBoundary'
import AppCrashed from './components/errors/AppCrashed'
import './fonts'
import './index.css'
import { applyTheme, initialTheme } from './hooks/useTheme'

// Avant le premier rendu, pour ne pas afficher l'autre thème un instant
applyTheme(initialTheme())

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary fallback={error => <AppCrashed error={error} />}>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
)
