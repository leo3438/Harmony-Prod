const WORDS = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix']

/** « trois clusters », « un nœud », « 12 machines » ; `feminine` pour « une » */
export function count(n: number, one: string, many: string, feminine = false) {
  const word = n === 1 && feminine ? 'une' : n <= 10 ? WORDS[n] : String(n)
  return `${word} ${n === 1 ? one : many}`
}

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Les dates du serveur sont en UTC, parfois sans le « Z » */
export const parseUtc = (s: string) => new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s.replace(' ', 'T')}Z`)

/** « 09:42 » aujourd'hui, sinon « 12/12 09:42 » */
export function clock(d: Date, now = new Date()) {
  const hm = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === now.toDateString() ? hm : `${d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })} ${hm}`
}

/** « depuis 12 min », « depuis 3 h », « depuis 2 jours » */
export function since(d: Date, now = new Date()) {
  const min = Math.max(0, Math.round((now.getTime() - d.getTime()) / 60000))
  if (min < 60) return `depuis ${min} min`
  const h = Math.round(min / 60)
  if (h < 48) return `depuis ${h} h`
  return `depuis ${Math.round(h / 24)} jours`
}
