/** Courbe remplie de la maquette : deux lignes de repère, l'heure de début et de fin */
interface Props {
  points: { time: number; value: number }[]
  /** Haut de l'échelle */
  max: number
  /** Étiquette d'une valeur de l'échelle (« 40 % », « 8 Go ») */
  label: (v: number) => string
  ariaLabel: string
  height?: number
}

const W = 600
const hm = (t: number) => new Date(t * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
const TEXT = { position: 'absolute' as const, fontSize: 11, color: 'var(--mut)', lineHeight: 1 }

// The SVG stretches to the width of the page; the labels are HTML so they are not stretched with it
export function AreaChart({ points, max, label, ariaLabel, height = 140 }: Props) {
  const top = 20
  const bottom = height - 20
  const mid = (top + bottom) / 2
  const y = (v: number) => bottom - (Math.min(v, max) / (max || 1)) * (bottom - top)
  const t0 = points[0]?.time ?? 0
  const t1 = points[points.length - 1]?.time ?? 1
  const x = (t: number) => (t1 === t0 ? 0 : ((t - t0) / (t1 - t0)) * W)
  const line = points.map(p => `${x(p.time).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')

  return (
    <div style={{ position: 'relative', height }} role="img" aria-label={ariaLabel}>
      <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" aria-hidden="true"
        style={{ width: '100%', height, display: 'block' }}>
        <line x1="0" y1={top} x2={W} y2={top} style={{ stroke: 'var(--line2)' }} vectorEffect="non-scaling-stroke" />
        <line x1="0" y1={mid} x2={W} y2={mid} style={{ stroke: 'var(--line2)' }} vectorEffect="non-scaling-stroke" />
        <line x1="0" y1={bottom} x2={W} y2={bottom} style={{ stroke: 'var(--axis)' }} vectorEffect="non-scaling-stroke" />
        {points.length > 1 && <>
          <polygon style={{ fill: 'var(--accT)' }} points={`0,${bottom} ${line} ${W},${bottom}`} />
          <polyline fill="none" style={{ stroke: 'var(--acc)' }} strokeWidth="1.6" points={line} vectorEffect="non-scaling-stroke" />
        </>}
      </svg>
      <span style={{ ...TEXT, left: 0, top: top - 15 }}>{label(max)}</span>
      <span style={{ ...TEXT, left: 0, top: mid - 15 }}>{label(max / 2)}</span>
      {points.length > 1 && <>
        <span style={{ ...TEXT, left: 0, bottom: 2 }}>{hm(t0)}</span>
        <span style={{ ...TEXT, right: 0, bottom: 2 }}>{hm(t1)}</span>
      </>}
    </div>
  )
}

/** Haut d'échelle lisible : 10, 20, 40, 60, 80 ou 100 % */
export function pctScale(maxValue: number) {
  return [10, 20, 40, 60, 80, 100].find(s => maxValue <= s * 0.9) ?? 100
}
