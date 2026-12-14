import { cloneElement, isValidElement, useRef, type ReactElement } from 'react'

/**
 * Wraps an icon that changes with a state (sun or moon, eye open or closed, spinner).
 * When the icon changes, the new one fades in with a blur; otherwise it simply appears.
 */
export function Swap({ children }: { children: ReactElement<{ className?: string }> }) {
  const shown = useRef<{ type: unknown; key: unknown } | null>(null)
  const changed = useRef(false)
  if (!isValidElement(children)) return children
  const prev = shown.current
  if (prev && (prev.type !== children.type || prev.key !== children.key)) changed.current = true
  shown.current = { type: children.type, key: children.key }
  if (!changed.current) return children
  const className = children.props.className
  return cloneElement(children, { className: className ? `${className} ico-swap` : 'ico-swap' })
}
