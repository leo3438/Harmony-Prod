// Comportements du site : thème, boutons « Copier », recherche et sommaire de la documentation.

const root = document.documentElement
const THEME_KEY = 'harmony-site-theme'

// ── Thème ────────────────────────────────────────────────────────────────────
function syncThemeButtons() {
  const label = root.classList.contains('dark') ? 'Passer au thème clair' : 'Passer au thème sombre'
  document.querySelectorAll('[data-theme-toggle]').forEach(b => { b.setAttribute('aria-label', label); b.title = label })
}
document.addEventListener('click', e => {
  const button = e.target.closest('[data-theme-toggle]')
  if (!button) return
  const next = root.classList.contains('dark') ? 'light' : 'dark'
  root.className = next
  try { localStorage.setItem(THEME_KEY, next) } catch { /* navigation privée : le choix vaut pour la page */ }
  button.classList.add('swapped')   // l'icône n'apparaît en fondu que quand elle change
  syncThemeButtons()
  drawDiagrams()
})
syncThemeButtons()

// ── Schémas Mermaid (documentation) ──────────────────────────────────────────
// Mermaid n'est chargé que sur les pages qui ont un schéma, et suit le thème du site.
const diagrams = [...document.querySelectorAll('pre.mermaid')]
diagrams.forEach(d => { d.dataset.source = d.textContent })
let mermaidReady = null
function drawDiagrams() {
  if (!diagrams.length) return
  mermaidReady ??= new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = '/mermaid.min.js'
    s.onload = resolve
    s.onerror = reject
    document.head.append(s)
  })
  mermaidReady.then(() => {
    const css = getComputedStyle(root)
    const v = name => css.getPropertyValue(name).trim()
    window.mermaid.initialize({
      startOnLoad: false, securityLevel: 'strict', theme: 'base', fontFamily: 'IBM Plex Sans, sans-serif',
      themeVariables: {
        background: v('--surf'), primaryColor: v('--surf'), primaryTextColor: v('--ink'), primaryBorderColor: v('--hovB'),
        lineColor: v('--mut'), textColor: v('--ink2'), edgeLabelBackground: v('--surf'), fontSize: '14px',
      },
    })
    diagrams.forEach(d => { d.removeAttribute('data-processed'); d.textContent = d.dataset.source })
    return window.mermaid.run({ nodes: diagrams })
  }).catch(() => {
    diagrams.forEach(d => { d.textContent = d.dataset.source })   // le texte du schéma reste lisible
  })
}
drawDiagrams()

// ── Copier ───────────────────────────────────────────────────────────────────
document.addEventListener('click', async e => {
  const button = e.target.closest('[data-copy]')
  if (!button) return
  try {
    await navigator.clipboard.writeText(button.dataset.copy)
    button.innerHTML = '<span>Copié</span>'
  } catch {
    button.textContent = 'Copie refusée'
  }
  button.classList.add('done')
  clearTimeout(button.timer)
  button.timer = setTimeout(() => { button.textContent = 'Copier'; button.classList.remove('done') }, 1600)
})

// ── Recherche (documentation) ────────────────────────────────────────────────
const search = document.querySelector('[data-search]')
if (search) {
  const input = search.querySelector('input')
  const list = search.querySelector('.results')
  const mac = /Mac|iPhone|iPad/.test(navigator.platform)
  search.querySelector('[data-shortcut]').textContent = mac ? '⌘K' : 'Ctrl K'
  const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  let index = null
  let selected = 0

  const load = async () => {
    if (!index) {
      const data = await (await fetch('/search.json')).json()
      index = data.map(e => ({ ...e, nh: norm(e.h), nt: norm(e.t), np: norm(e.p) }))
    }
    return index
  }
  const snippet = (text, word) => {
    const i = norm(text).indexOf(word)
    if (i < 0) return text.slice(0, 110)
    let start = Math.max(0, i - 40)
    if (start) start = text.indexOf(' ', start) + 1 || start  // commencer sur un mot entier
    return (start ? '…' : '') + text.slice(start, start + 110) + '…'
  }
  const escapeHtml = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  const show = items => {
    list.hidden = false
    input.setAttribute('aria-expanded', 'true')
    selected = 0
    list.innerHTML = items.length ? items.map((it, i) => `<li><a role="option" href="${it.u}"${i === 0 ? ' class="sel"' : ''}>` +
      `${escapeHtml(it.h === it.p ? it.p : `${it.p}, ${it.h}`)}<small>${escapeHtml(it.s)}</small></a></li>`).join('')
      : '<li class="none">Aucun résultat.</li>'
  }
  const hide = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false') }

  input.addEventListener('input', async () => {
    const words = norm(input.value).split(/\s+/).filter(w => w.length > 1)
    if (!words.length) return hide()
    const all = await load()
    const found = all.map(e => {
      if (!words.every(w => e.nh.includes(w) || e.nt.includes(w) || e.np.includes(w))) return null
      const score = words.reduce((n, w) => n + (e.nh.includes(w) ? 5 : 0) + (e.np.includes(w) ? 2 : 0) + (e.nt.includes(w) ? 1 : 0), 0)
      return { ...e, score, s: snippet(e.t, words[0]) }
    }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 8)
    show(found)
  })
  input.addEventListener('keydown', e => {
    const links = [...list.querySelectorAll('a')]
    if (e.key === 'Escape') { hide(); input.blur() }
    if (!links.length || list.hidden) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      links[selected].classList.remove('sel')
      selected = (selected + (e.key === 'ArrowDown' ? 1 : links.length - 1)) % links.length
      links[selected].classList.add('sel')
      links[selected].scrollIntoView({ block: 'nearest' })
    }
    if (e.key === 'Enter') { e.preventDefault(); links[selected].click() }
  })
  document.addEventListener('keydown', e => {
    if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); input.focus(); input.select() }
  })
  document.addEventListener('click', e => { if (!search.contains(e.target)) hide() })
}

// ── Sommaire de la page : suit la lecture ────────────────────────────────────
const tocLinks = [...document.querySelectorAll('.toc')]
if (tocLinks.length) {
  const headings = tocLinks.map(a => document.getElementById(decodeURIComponent(a.hash.slice(1)))).filter(Boolean)
  const update = () => {
    let current = headings[0]
    for (const h of headings) if (h.getBoundingClientRect().top < 120) current = h
    tocLinks.forEach(a => a.classList.toggle('on', decodeURIComponent(a.hash.slice(1)) === current?.id))
  }
  addEventListener('scroll', update, { passive: true })
  update()
}
