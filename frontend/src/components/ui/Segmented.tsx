import { useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

export interface SegOption<T extends string> { value: T; label: ReactNode }

interface Props<T extends string> {
  options: SegOption<T>[]
  value: T
  onChange: (v: T) => void
  label: string
  /** Pastilles (téléphone) au lieu du bloc segmenté */
  chips?: boolean
  className?: string
}

/**
 * Choix entre quelques options. La marque de sélection glisse
 * d'une option à l'autre au lieu de sauter.
 */
export function Segmented<T extends string>({ options, value, onChange, label, chips, className }: Props<T>) {
  const box = useRef<HTMLDivElement>(null)
  const [mark, setMark] = useState<{ left: number; width: number } | null>(null)

  useLayoutEffect(() => {
    const measure = () => {
      const el = box.current?.querySelector<HTMLElement>('[aria-pressed=true]')
      setMark(el ? { left: el.offsetLeft, width: el.offsetWidth } : null)
    }
    measure()
    // Les libellés changent de largeur avec les nombres et la police qui arrive
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    if (ro && box.current) ro.observe(box.current)
    return () => ro?.disconnect()
  }, [value, options.length])

  return (
    <div ref={box} role="group" aria-label={label} className={`${chips ? 'segchips' : 'segbox'} ${className ?? ''}`}>
      {mark && <span className="segmark" aria-hidden="true" style={{ transform: `translateX(${mark.left}px)`, width: mark.width }} />}
      {options.map(o => (
        <button key={o.value} type="button" className={chips ? 'chip' : 'seg'} aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
