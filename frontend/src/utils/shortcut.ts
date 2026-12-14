const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

/** Raccourci de la recherche, tel qu'écrit sur ce système : ⌘K sur Mac, Ctrl K ailleurs */
export const shortcutLabel = () => (isMac ? '⌘K' : 'Ctrl K')
