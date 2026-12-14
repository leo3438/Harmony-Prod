/** Couleur de la maquette avec transparence, pour les styles en ligne (marche avec var(--x)) */
export const tint = (color: string, alpha: string | number) => {
  const pct = typeof alpha === 'number' ? alpha : Math.round(parseInt(alpha, 16) / 2.55)
  return `color-mix(in srgb, ${color} ${pct}%, transparent)`
}

/** Couleurs distinctes pour les graphiques à plusieurs parts */
export const SERIES = ['var(--acc)', 'var(--bwB)', 'var(--ok)', 'var(--warn)', 'var(--mut)', 'var(--ink2)', 'var(--err)']
