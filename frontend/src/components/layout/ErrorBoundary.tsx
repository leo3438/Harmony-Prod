import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  /** Ce qui s'affiche à la place, avec l'erreur attrapée */
  fallback: (error: Error) => ReactNode
  children: ReactNode
}

/** Attrape une erreur d'affichage pour montrer une page d'erreur au lieu d'un écran blanc */
export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Erreur d\'affichage', error, info.componentStack)
  }

  render() {
    return this.state.error ? this.props.fallback(this.state.error) : this.props.children
  }
}
