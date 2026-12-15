// Construit les deux sites statiques :
//   dist/landing : la page de présentation (domaine principal)
//   dist/docs    : la documentation, générée depuis docs/guide/*.md (sous-domaine docs.)
//
// node build.mjs            build de mise en ligne, pour harmony-prox.fr : refuse des mentions légales incomplètes
// node build.mjs --preview  build local, avec des liens vers localhost et un avertissement à la place

import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Marked } from 'marked'
import config from './site.config.mjs'

const ROOT = dirname(fileURLToPath(import.meta.url))
const GUIDE = join(ROOT, '..', 'docs', 'guide')
const DIST = join(ROOT, 'dist')
const PREVIEW = process.argv.includes('--preview')
if (PREVIEW) {   // les liens entre les deux sites pointent vers l'aperçu local
  config.siteUrl = process.env.SITE_URL || 'http://localhost:4321'
  config.docsUrl = process.env.DOCS_URL || 'http://localhost:4322'
}
const DESCRIPTION = "Harmony réunit les machines, les sauvegardes et les alertes de tous vos clusters " +
  "Proxmox VE dans une interface web libre, que vous installez chez vous."

// ── Outils ───────────────────────────────────────────────────────────────────

export const escape = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Identifiant d'un titre, calculé comme GitHub : les liens du guide marchent aux deux endroits. */
export const slugify = text => text.toLowerCase().trim()
  .replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-')

const plain = html => html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/\s+/g, ' ').trim()

function write(path, content) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

// ── Gabarit commun ───────────────────────────────────────────────────────────

export const THEME_SCRIPT = "try{var t=localStorage.getItem('harmony-site-theme');" +
  "document.documentElement.className=t||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')}catch(e){}"

function page({ base, path, title, description, body, noindex = false, jsonLd = null }) {
  const url = base + path
  return `<!doctype html>
<html lang="fr" class="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<meta name="description" content="${escape(description)}">
${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${url}">`}
<meta property="og:type" content="website">
<meta property="og:site_name" content="Harmony">
<meta property="og:locale" content="fr_FR">
<meta property="og:title" content="${escape(title)}">
<meta property="og:description" content="${escape(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${base}/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0E5E8A">
<link rel="icon" href="/logo.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/sans-400.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/style.css">
<script>${THEME_SCRIPT}</script>
<script src="/site.js" defer></script>
${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>\n` : ''}</head>
<body>
${body}
</body>
</html>
`
}

function assets(dir, { mermaid = false, shots = false } = {}) {
  const fonts = join(ROOT, 'node_modules', '@fontsource')
  const font = (family, weight) => join(fonts, `ibm-plex-${family}`, 'files', `ibm-plex-${family}-latin-${weight}-normal.woff2`)
  for (const w of [400, 500, 600]) cpSync(font('sans', w), join(dir, 'fonts', `sans-${w}.woff2`))
  cpSync(font('mono', 400), join(dir, 'fonts', 'mono-400.woff2'))
  cpSync(join(ROOT, 'src', 'style.css'), join(dir, 'style.css'))
  cpSync(join(ROOT, 'src', 'site.js'), join(dir, 'site.js'))
  cpSync(join(ROOT, '..', 'frontend', 'public', 'icons', 'icon.svg'), join(dir, 'logo.svg'))
  cpSync(join(ROOT, 'src', 'og.png'), join(dir, 'og.png'))
  if (shots) cpSync(join(ROOT, 'src', 'shots'), join(dir, 'shots'), { recursive: true })
  // Mermaid ne se charge que sur les pages qui ont un schéma
  if (mermaid) cpSync(join(ROOT, 'node_modules', 'mermaid', 'dist', 'mermaid.min.js'), join(dir, 'mermaid.min.js'))
}

// Les noms des auteurs, en français : « A, B et C »
const names = list => list.length > 1 ? `${list.slice(0, -1).join(', ')} et ${list.at(-1)}` : list[0]

// Icônes Papicons de l'appli : lune pour passer en sombre, soleil pour passer en clair
const MOON = '<svg class="ico moon" viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M11 3.857c.79 0 1 1.185.464 1.764a5.5 5.5 0 0 0 7.77 7.772c.58-.536 1.766-.325 1.766.464.003 4.97-4.03 8-9 8a9 9 0 0 1-9-9c0-4.97 3.03-9 8-9"/></svg>'
const SUN = '<svg class="ico sun" viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M15 12.857a3 3 0 1 1-6 0 3 3 0 0 1 6 0"/><path fill-rule="evenodd" clip-rule="evenodd" d="M12.224 2.713c.974.11 1.65 1.22 3.004 3.441 2.58-.326 3.87-.49 4.563.202q.16.16.28.352c.52.83.075 2.05-.818 4.493 1.864 1.814 2.796 2.72 2.687 3.694q-.025.225-.1.438c-.323.925-1.557 1.338-4.023 2.163-.256 2.588-.385 3.882-1.214 4.403q-.191.12-.403.195c-.925.323-2.018-.384-4.2-1.797-2.183 1.413-3.275 2.12-4.2 1.797a2 2 0 0 1-.404-.195c-.83-.521-.957-1.815-1.213-4.403-2.466-.825-3.7-1.238-4.023-2.163a2 2 0 0 1-.1-.438c-.11-.973.823-1.88 2.687-3.694-.893-2.442-1.339-3.663-.818-4.493q.12-.192.28-.352c.692-.692 1.983-.528 4.563-.202 1.353-2.22 2.03-3.331 3.004-3.441a2 2 0 0 1 .448 0m-.225 5.144a5 5 0 1 0 .001 10 5 5 0 0 0 0-10"/></svg>'
export const themeButton = () => `<button type="button" class="themebtn" data-theme-toggle aria-label="Passer au thème sombre">${MOON}${SUN}</button>`

function seoFiles(dir, base, paths) {
  write(join(dir, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${base}/sitemap.xml\n`)
  write(join(dir, 'sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    paths.map(p => `  <url><loc>${base}${p}</loc></url>\n`).join('') + '</urlset>\n')
}


// ── Landing ──────────────────────────────────────────────────────────────────

function landingFooter() {
  return `<footer class="band lfoot">
<div class="wrap">
<span>Harmony, licence MIT.</span>
<a class="mut" href="${config.docsUrl}/">Documentation</a>
<a class="mut" href="${config.repoUrl}">GitHub</a>
<a class="mut" href="/mentions-legales/">Mentions légales</a>
</div>
</footer>`
}

// En-tête des pages secondaires de la landing (mentions légales, page introuvable)
const siteHeader = () => `<header class="lhead"><div class="wrap"><a class="brand" href="/"><img src="/logo.svg" alt="">Harmony</a>
<a class="top" href="${config.docsUrl}/">Documentation</a><a class="top" href="${config.repoUrl}">GitHub</a>${themeButton()}</div></header>`

function legalPage() {
  const { publishers, contact, host } = config.legal
  const missing = (v, what) => v ? escape(v) : `<strong>${what} à compléter</strong>`
  return `${siteHeader()}
<main class="art" style="max-width: 1120px; margin: 0 auto; padding: 56px 32px 80px"><div>
<h1>Mentions légales</h1>

<h2 id="editeur">Éditeur</h2>
<p>Ce site est édité à titre personnel, dans le cadre d'un projet d'école, par ${escape(names(publishers))}.
Contact : ${contact ? `<a href="mailto:${escape(contact)}">${escape(contact)}</a>` : missing('', 'Adresse de contact')}.</p>
<p>Directeurs de la publication : ${escape(names(publishers))}.</p>

<h2 id="hebergeur">Hébergeur</h2>
<p>${missing(host.name, "Nom de l'hébergeur")}<br>${missing(host.address, 'Adresse')}<br>${missing(host.phone, 'Téléphone')}</p>

<h2 id="donnees">Données personnelles et cookies</h2>
<p>Ce site ne dépose aucun cookie et n'utilise aucun outil de mesure d'audience ni aucun service tiers :
les polices de caractères sont servies par ce site lui-même. Aucun bandeau de consentement n'est donc nécessaire.</p>
<p>Le choix du thème clair ou sombre est gardé dans votre navigateur (stockage local). Il n'est jamais envoyé
au serveur, et vous pouvez l'effacer à tout moment depuis les réglages de votre navigateur.</p>
<p>Comme tout serveur web, l'hébergement enregistre l'adresse IP et la page demandée à chaque visite, pour des
raisons de sécurité. Ces journaux ne servent à rien d'autre et ne sont pas transmis à des tiers. Vous pouvez
demander l'accès ou l'effacement des données vous concernant à l'adresse de contact ci-dessus, et saisir la
<a href="https://www.cnil.fr/fr/plaintes">CNIL</a> si vous estimez que vos droits ne sont pas respectés.</p>
<p>Harmony lui-même, le logiciel que vous installez, tourne chez vous : aucune de vos données ne nous est envoyée.</p>

<h2 id="propriete">Propriété intellectuelle et marques</h2>
<p>Le code d'Harmony et de ce site est publié sous <a href="${config.repoUrl}/blob/${config.branch}/LICENSE">licence MIT</a>.
Les polices IBM Plex sont publiées sous licence SIL Open Font License 1.1.</p>
<p>Proxmox est une marque déposée de Proxmox Server Solutions GmbH. Harmony est un projet indépendant, ni affilié à
Proxmox Server Solutions GmbH ni approuvé par elle. Les autres marques citées appartiennent à leurs propriétaires.</p>
</div></main>
${landingFooter()}`
}

function supportLine() {
  const v = config.testedProxmox
  const pve = v.length ? `Essayé avec Proxmox VE ${v.join(', ').replace(/, ([^,]*)$/, ' et $1')}.` : 'Pour Proxmox VE.'
  return `${pve} Processeurs x86 et ARM.`
}

function buildLanding() {
  const dir = join(DIST, 'landing')
  assets(dir, { shots: true })
  const html = readFileSync(join(ROOT, 'src', 'landing.html'), 'utf8')
    .replaceAll('{{DOCS_URL}}', config.docsUrl).replaceAll('{{REPO_URL}}', config.repoUrl)
    .replaceAll('{{SUPPORT_LINE}}', supportLine()).replaceAll('{{THEME_BUTTON}}', themeButton())
  const base = config.siteUrl
  write(join(dir, 'index.html'), page({
    base, path: '/', title: 'Harmony, tous vos clusters Proxmox sur un seul écran', description: DESCRIPTION,
    body: html + '\n' + landingFooter(),
    jsonLd: {
      '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'Harmony',
      description: DESCRIPTION, applicationCategory: 'DeveloperApplication', operatingSystem: 'Linux (Docker)',
      license: 'https://opensource.org/licenses/MIT', url: base + '/', codeRepository: config.repoUrl,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
    },
  }))
  write(join(dir, 'mentions-legales', 'index.html'), page({
    base, path: '/mentions-legales/', title: 'Mentions légales, Harmony',
    description: "Éditeur, hébergeur, données personnelles et marques du site d'Harmony.", body: legalPage(),
  }))
  write(join(dir, '404.html'), page({
    base, path: '/404.html', title: 'Page introuvable, Harmony', description: DESCRIPTION, noindex: true,
    body: `${siteHeader()}<main class="wrap hero"><h1>Page introuvable</h1><p class="lead">Cette adresse ne mène à aucune page.</p>
<div class="actions"><a class="btn bp" href="/">Retour à l'accueil</a><a class="btn" href="${config.docsUrl}/">Documentation</a></div></main>`,
  }))
  seoFiles(dir, base, ['/', '/mentions-legales/'])
}

// ── Documentation ────────────────────────────────────────────────────────────

/** Chapitres et groupes, dans l'ordre du sommaire docs/guide/README.md. */
export function readSummary() {
  const text = readFileSync(join(GUIDE, 'README.md'), 'utf8')
  const groups = []
  for (const line of text.split('\n')) {
    const group = line.match(/^## (.+)/)
    if (group) groups.push({ name: group[1], chapters: [] })
    const item = line.match(/^\d+\. \[(.+?)\]\((.+?\.md)\) : (.+)/)
    if (item && groups.length) {
      groups.at(-1).chapters.push({ title: item[1], file: item[2], summary: item[3],
        slug: item[2].replace(/^\d+-/, '').replace(/\.md$/, ''), group: groups.at(-1).name })
    }
  }
  return groups
}

const NOTE = /^⚠️?\s*/

/** Transforme un chapitre Markdown en HTML : titres ancrés, liens réécrits, blocs de code copiables. */
export function renderChapter(markdown, chapters) {
  const bySlugFile = Object.fromEntries(chapters.map(c => [c.file, c.slug]))
  const ids = new Set()
  const toc = []
  const sections = []
  const marked = new Marked()
  marked.use({
    renderer: {
      heading({ tokens, depth }) {
        const html = this.parser.parseInline(tokens)
        if (depth === 1) return ''
        let id = slugify(plain(html)), n = 1
        while (ids.has(id)) id = `${slugify(plain(html))}-${n++}`
        ids.add(id)
        if (depth === 2) toc.push({ id, label: plain(html) })
        sections.push({ id, heading: plain(html), text: '' })
        return `<h${depth} id="${escape(id)}">${html}</h${depth}>\n`
      },
      code({ text, lang }) {
        if (lang === 'mermaid') return `<div class="diagram-box"><pre class="mermaid">${escape(text)}</pre></div>\n`
        return `<div class="pre"><code>${escape(text)}</code><button class="copy" type="button" data-copy="${escape(text)}">Copier</button></div>\n`
      },
      codespan({ text }) { return `<code class="ic">${escape(text)}</code>` },
      table(token) {
        const cell = c => this.parser.parseInline(c.tokens)
        const head = token.header.map(c => `<th scope="col">${cell(c)}</th>`).join('')
        const rows = token.rows.map(r => `<tr>${r.map(c => `<td>${cell(c)}</td>`).join('')}</tr>`).join('\n')
        return `<div class="tscroll"><table class="t"><thead><tr>${head}</tr></thead><tbody>\n${rows}\n</tbody></table></div>\n`
      },
      paragraph({ tokens, raw }) {
        const html = this.parser.parseInline(tokens)
        if (NOTE.test(raw) && raw.startsWith('⚠')) {
          return `<div class="note" role="note"><p><strong>Important.</strong> ${html.replace(NOTE, '')}</p></div>\n`
        }
        return `<p>${html}</p>\n`
      },
      listitem(item) {
        // Une remarque « ⚠️ » à l'intérieur d'un point de liste devient un encadré dans ce point
        const html = this.parser.parse(item.tokens, !!item.loose)
          .replace(/(<br>|\n)?⚠️?\s*([^]*?)(?=<div class="pre"|$)/, (_, __, note) =>
            `<div class="note" role="note"><p><strong>Important.</strong> ${note.trim()}</p></div>`)
        return `<li>${html}</li>\n`
      },
      link({ href, tokens }) {
        const inner = this.parser.parseInline(tokens)
        return `<a href="${escape(rewriteLink(href, bySlugFile))}"${/^https?:/.test(href) && !href.startsWith(config.docsUrl) ? ' rel="noopener"' : ''}>${inner}</a>`
      },
    },
  })
  const tokens = marked.lexer(markdown)
  const h1 = tokens.find(t => t.type === 'heading' && t.depth === 1)
  const title = h1 ? plain(marked.parseInline(h1.text)) : ''
  // Premier paragraphe avant tout sous-titre : le chapeau de la page
  const first = tokens.findIndex(t => t.type !== 'space' && t !== h1)
  if (tokens[first]?.type === 'paragraph') tokens[first].lead = true
  let html = marked.parser(tokens)
  if (tokens[first]?.lead) html = html.replace('<p>', '<p class="lead">')
  // Texte de chaque section, pour la recherche
  const parts = html.split(/<h[23] id="[^"]*">.*?<\/h[23]>/)
  const intro = { id: '', heading: title, text: plain(parts[0]) }
  sections.forEach((s, i) => { s.text = plain(parts[i + 1] || '') })
  return { title, html, toc, sections: [intro, ...sections] }
}

function rewriteLink(href, bySlugFile) {
  const m = href.match(/^([\w.-]+\.md)?(#.*)?$/)
  if (m && (m[1] || m[2])) {
    if (!m[1]) return href
    const slug = m[1] === 'README.md' ? '' : bySlugFile[m[1]]
    if (slug === undefined) throw new Error(`Lien vers un chapitre inconnu : ${href}`)
    return `/${slug ? slug + '/' : ''}${m[2] || ''}`
  }
  const repo = href.match(/^((?:\.\.\/)+)(.+)$/)
  if (repo) {   // fichier du dépôt hors du guide : lien vers GitHub
    const path = join('docs/guide', repo[1] + repo[2]).replace(/\\/g, '/')
    return `${config.repoUrl}/blob/${config.branch}/${path}`
  }
  return href
}

function docsHeader() {
  return `<header class="dhead"><div class="bar">
<a class="brand" href="/"><img src="/logo.svg" alt="">Harmony</a>
<span class="what">Documentation</span>
<span style="flex-grow: 1"></span>
<div class="search" data-search>
<label><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="7" cy="7" r="5"></circle><path d="M11 11l3.5 3.5"></path></svg>
<span class="sr">Rechercher dans la documentation</span>
<input type="search" placeholder="Rechercher dans la doc" autocomplete="off" aria-controls="results" aria-expanded="false">
<kbd data-shortcut>⌘K</kbd></label>
<ul class="results" id="results" role="listbox" hidden></ul>
</div>
<a class="gh" href="${config.repoUrl}">GitHub</a>
<a class="gh" href="${config.siteUrl}/">Site</a>
${themeButton()}
</div></header>`
}

function sideNav(groups, current) {
  const link = c => `<a class="nav" href="/${c.slug}/"${c.slug === current ? ' aria-current="page"' : ''}>${escape(c.title)}</a>`
  return {
    side: `<nav class="side" aria-label="Chapitres">\n${groups.map(g =>
      `<div><p class="grp">${escape(g.name)}</p>\n${g.chapters.map(link).join('\n')}</div>`).join('\n')}\n</nav>`,
    mobile: (label) => `<details class="mnav"><summary>Chapitres : ${escape(label)}</summary><div>
<a class="nav" href="/"${current === '' ? ' aria-current="page"' : ''}>Sommaire</a>
${groups.flatMap(g => g.chapters).map(link).join('\n')}</div></details>`,
  }
}

function docsFooter() {
  return `<footer class="band lfoot"><div class="wrap">
<span>Harmony, licence MIT.</span>
<a class="mut" href="${config.siteUrl}/">Site d'Harmony</a>
<a class="mut" href="${config.siteUrl}/mentions-legales/">Mentions légales</a>
</div></footer>`
}

function buildDocs() {
  const dir = join(DIST, 'docs')
  assets(dir, { mermaid: true })
  const base = config.docsUrl
  const groups = readSummary()
  const chapters = groups.flatMap(g => g.chapters)
  const index = []

  chapters.forEach((c, i) => {
    const r = renderChapter(readFileSync(join(GUIDE, c.file), 'utf8'), chapters)
    if (r.title !== c.title) throw new Error(`${c.file} : le titre « ${r.title} » diffère du sommaire « ${c.title} »`)
    const nav = sideNav(groups, c.slug)
    const prev = chapters[i - 1], next = chapters[i + 1]
    const pager = `<div class="pager">${prev ? `<a class="prev" href="/${prev.slug}/"><small>Précédent</small><span>${escape(prev.title)}</span></a>` : ''}${next ? `<a class="next" href="/${next.slug}/"><small>Suivant</small><span>${escape(next.title)}</span></a>` : ''}</div>`
    const toc = r.toc.length ? `<aside class="onpage" aria-label="Sur cette page"><div><p>Sur cette page</p><nav>
${r.toc.map(t => `<a class="toc" href="#${escape(t.id)}">${escape(t.label)}</a>`).join('\n')}</nav></div></aside>` : ''
    const description = `${c.title} : ${c.summary.replace(/\.$/, '')}. Documentation d'Harmony, l'interface web pour vos clusters Proxmox VE.`
    write(join(dir, c.slug, 'index.html'), page({
      base, path: `/${c.slug}/`, title: `${c.title}, documentation d'Harmony`, description,
      body: `${docsHeader()}
<div class="layout">
${nav.side}
<main class="art"><div>
${nav.mobile(c.title)}
<div class="kicker">${escape(c.group)}</div>
<h1>${escape(c.title)}</h1>
${r.html}${pager}
<p class="edit"><a href="${config.repoUrl}/edit/${config.branch}/docs/guide/${c.file}">Corriger cette page sur GitHub</a></p>
</div></main>
${toc}
</div>
${docsFooter()}`,
      jsonLd: { '@context': 'https://schema.org', '@type': 'TechArticle', headline: c.title, description,
        inLanguage: 'fr', url: `${base}/${c.slug}/` },
    }))
    for (const s of r.sections) {
      index.push({ p: c.title, h: s.heading, u: `/${c.slug}/${s.id ? '#' + s.id : ''}`, t: s.text })
    }
  })

  // Sommaire
  const intro = renderChapter(readFileSync(join(GUIDE, 'README.md'), 'utf8').split('\n## ')[0], chapters)
  const nav = sideNav(groups, '')
  write(join(dir, 'index.html'), page({
    base, path: '/', title: "Documentation d'Harmony", description: "Installer Harmony et s'en servir : " +
      'premiers pas, machines, sauvegardes, alertes, comptes et dépannage.',
    body: `${docsHeader()}
<div class="layout">
${nav.side}
<main class="art"><div>
${nav.mobile('Sommaire')}
<h1>${escape(intro.title)}</h1>
${intro.html}
${groups.map(g => `<h2 id="${slugify(g.name)}">${escape(g.name)}</h2>
<ul class="chapters">${g.chapters.map(c => `<li><a href="/${c.slug}/">${escape(c.title)}</a><span>${escape(c.summary[0].toUpperCase() + c.summary.slice(1))}</span></li>`).join('\n')}</ul>`).join('\n')}
<p class="edit"><a href="${config.repoUrl}/blob/${config.branch}/docs/ARCHITECTURE.md">Fonctionnement interne, pour les développeurs</a></p>
</div></main>
</div>
${docsFooter()}`,
  }))
  write(join(dir, '404.html'), page({
    base, path: '/404.html', title: "Page introuvable, documentation d'Harmony", description: DESCRIPTION, noindex: true,
    body: `${docsHeader()}<main class="art"><div><h1>Page introuvable</h1>
<p class="lead">Cette page de la documentation n'existe pas, ou a changé d'adresse. La recherche en haut de la page peut aider.</p>
<p><a href="/">Revenir au sommaire</a></p></div></main>`,
  }))
  write(join(dir, 'search.json'), JSON.stringify(index))
  seoFiles(dir, base, ['/', ...chapters.map(c => `/${c.slug}/`)])
}

// ── Lancement ────────────────────────────────────────────────────────────────

function checkLegal() {
  const { contact, host } = config.legal
  const missing = [!contact.trim() && 'LEGAL_CONTACT', !host.name && 'LEGAL_HOST_NAME',
    !host.address && 'LEGAL_HOST_ADDRESS', !host.phone && 'LEGAL_HOST_PHONE'].filter(Boolean)
  const local = !PREVIEW && [config.siteUrl, config.docsUrl].some(u => !u.startsWith('https://'))
  if (!missing.length && !local) return
  const why = [missing.length && `mentions légales incomplètes (${missing.join(', ')})`,
    local && 'SITE_URL et DOCS_URL doivent être des adresses https'].filter(Boolean).join(' ; ')
  if (!PREVIEW) {
    console.error(`Build refusé : ${why}. Voir website/README.md, ou lancer « npm run preview » pour un essai local.`)
    process.exit(1)
  }
  console.warn(`Aperçu local seulement : ${why}.`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  checkLegal()
  rmSync(DIST, { recursive: true, force: true })
  buildLanding()
  buildDocs()
  console.log(`Sites construits dans ${DIST} : landing/ et docs/`)
}
