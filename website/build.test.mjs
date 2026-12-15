import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { THEME_SCRIPT, readSummary, renderChapter, slugify } from './build.mjs'

const ROOT = dirname(fileURLToPath(import.meta.url))
const GUIDE = join(ROOT, '..', 'docs', 'guide')
const DOCS = join(ROOT, 'dist', 'docs')
const LANDING = join(ROOT, 'dist', 'landing')
const PROD = { SITE_URL: 'https://harmony.exemple.fr', DOCS_URL: 'https://docs.harmony.exemple.fr',
  LEGAL_CONTACT: 'contact@arnaudroyer.fr', LEGAL_HOST_NAME: 'Hébergeur', LEGAL_HOST_ADDRESS: '1 rue X', LEGAL_HOST_PHONE: '01 02 03 04 05' }

const build = env => spawnSync('node', ['build.mjs'], { cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8' })
const html = path => readFileSync(path, 'utf8')
const pages = dir => readdirSync(dir, { recursive: true }).filter(f => f.endsWith('.html')).map(f => join(dir, f))

test('la mise en ligne est refusée sans mentions légales ni adresses publiques', () => {
  const r = build({ SITE_URL: 'http://localhost:4321', LEGAL_CONTACT: ' ' })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /mentions légales incomplètes.*LEGAL_CONTACT/)
  assert.match(r.stderr, /SITE_URL et DOCS_URL doivent être des adresses https/)
})

test('sans réglage, le site est construit pour harmony-prox.fr', () => {
  const r = build({ SITE_URL: '', DOCS_URL: '', LEGAL_CONTACT: '', LEGAL_HOST_NAME: '', LEGAL_HOST_ADDRESS: '', LEGAL_HOST_PHONE: '' })
  assert.equal(r.status, 0, r.stderr)
  assert.match(html(join(LANDING, 'index.html')), /<link rel="canonical" href="https:\/\/harmony-prox.fr\/">/)
  assert.match(html(join(LANDING, 'index.html')), /href="https:\/\/docs.harmony-prox.fr\/installation\/"/)
  assert.match(readFileSync(join(DOCS, 'robots.txt'), 'utf8'), /Sitemap: https:\/\/docs.harmony-prox.fr\/sitemap.xml/)
  assert.match(html(join(LANDING, 'mentions-legales', 'index.html')), /mailto:contact@arnaudroyer.fr/)
})

test('le build de mise en ligne utilise les vraies adresses', () => {
  const r = build(PROD)
  assert.equal(r.status, 0, r.stderr)
  const home = html(join(LANDING, 'index.html'))
  assert.match(home, /<link rel="canonical" href="https:\/\/harmony.exemple.fr\/">/)
  assert.match(home, /href="https:\/\/docs.harmony.exemple.fr\/installation\/"/)
  assert.doesNotMatch(home, /localhost|\{\{/)
  assert.match(html(join(LANDING, 'mentions-legales', 'index.html')), /Hébergeur<br>1 rue X<br>01 02 03 04 05/)
  assert.match(readFileSync(join(DOCS, 'sitemap.xml'), 'utf8'), /<loc>https:\/\/docs.harmony.exemple.fr\/depannage\/<\/loc>/)
})

test('chaque fichier du guide est dans le sommaire, et inversement', () => {
  const listed = readSummary().flatMap(g => g.chapters.map(c => c.file)).sort()
  const files = readdirSync(GUIDE).filter(f => /^\d+-.*\.md$/.test(f)).sort()
  assert.deepEqual(listed, files)
})

test('les identifiants de titres sont ceux de GitHub', () => {
  assert.equal(slugify("Accès depuis l'extérieur"), 'accès-depuis-lextérieur')
  assert.equal(slugify('Et le SSH ?'), 'et-le-ssh-')
  assert.equal(slugify('1. Se connecter'), '1-se-connecter')
})

test('chaque lien interne de la documentation mène à une page et à un titre qui existent', () => {
  build(PROD)
  const broken = []
  for (const file of pages(DOCS)) {
    for (const [, href] of html(file).matchAll(/href="(\/[^"]*)"/g)) {
      const [path, hash] = href.split('#')
      if (/\.(css|svg|png|woff2)$/.test(path)) continue
      const target = join(DOCS, path, 'index.html')
      if (!existsSync(target)) { broken.push(`${file}: ${href}`); continue }
      if (hash && !html(target).includes(`id="${hash}"`)) broken.push(`${file}: ${href}`)
    }
  }
  assert.deepEqual(broken, [])
})

test('le code et les remarques du guide sont bien rendus', () => {
  const chapters = readSummary().flatMap(g => g.chapters)
  const r = renderChapter('# T\n\nChapeau.\n\n## A\n\nOuvrir `http://<ip>:3000`.\n\n⚠️ Attention.\n\n```bash\nls <dossier>\n```\n', chapters)
  assert.equal(r.title, 'T')
  assert.match(r.html, /<p class="lead">Chapeau.<\/p>/)
  assert.match(r.html, /<code class="ic">http:\/\/&lt;ip&gt;:3000<\/code>/)
  assert.match(r.html, /<div class="note" role="note"><p><strong>Important.<\/strong> Attention.<\/p><\/div>/)
  assert.match(r.html, /data-copy="ls &lt;dossier&gt;"/)
  assert.deepEqual(r.toc, [{ id: 'a', label: 'A' }])
})

test('les liens vers le reste du dépôt partent vers GitHub', () => {
  const chapters = readSummary().flatMap(g => g.chapters)
  const r = renderChapter('Voir [archi](../ARCHITECTURE.md) et [réglages](../../README.md#réglages).', chapters)
  assert.match(r.html, /href="https:\/\/github.com\/[^"]+\/blob\/main\/docs\/ARCHITECTURE.md"/)
  assert.match(r.html, /href="https:\/\/github.com\/[^"]+\/blob\/main\/README.md#réglages"/)
  assert.throws(() => renderChapter('[x](99-absent.md)', chapters), /chapitre inconnu/)
})

test('la recherche couvre chaque chapitre', () => {
  build(PROD)
  const index = JSON.parse(readFileSync(join(DOCS, 'search.json'), 'utf8'))
  for (const c of readSummary().flatMap(g => g.chapters)) {
    assert.ok(index.some(e => e.u === `/${c.slug}/` && e.p === c.title), c.slug)
  }
  assert.ok(index.some(e => e.h === 'Être prévenu' && e.t.includes('Telegram')))
})

test('chaque page a un titre, une description et une seule balise h1', () => {
  build(PROD)
  for (const file of [...pages(DOCS), ...pages(LANDING)]) {
    const page = html(file)
    assert.match(page, /<title>[^<]{10,}<\/title>/, file)
    assert.match(page, /<meta name="description" content="[^"]{40,}">/, file)
    assert.equal(page.match(/<h1[ >]/g)?.length, 1, file)
  }
})

test('aucun service tiers : ni police, ni script, ni mesure d\'audience venus d\'ailleurs', () => {
  build(PROD)
  for (const file of [...pages(DOCS), ...pages(LANDING)]) {
    const page = html(file)
    const loaded = /<script[^>]+src="(https?:[^"]+)"|<link rel="(?:stylesheet|preload|icon|preconnect)"[^>]+href="(https?:[^"]+)"|<img[^>]+src="(https?:[^"]+)"/g
    for (const [, src] of page.matchAll(loaded)) {
      assert.fail(`${file} charge ${src}`)
    }
  }
})

test("pas de tiret cadratin dans les textes du site", () => {
  const sources = ['src/landing.html', 'src/site.js', 'build.mjs'].map(f => readFileSync(join(ROOT, f), 'utf8'))
  const guide = readdirSync(GUIDE).map(f => readFileSync(join(GUIDE, f), 'utf8'))
  for (const text of [...sources, ...guide]) assert.ok(!text.includes('—'))
})

test('le JavaScript du site est valide', () => {
  execFileSync('node', ['--check', join(ROOT, 'src', 'site.js')])
})

test("le nginx du conteneur autorise le script du thème, et lui seul", () => {
  const hash = createHash('sha256').update(THEME_SCRIPT).digest('base64')
  const conf = readFileSync(join(ROOT, 'nginx', 'headers.conf'), 'utf8')
  assert.match(conf, new RegExp(`script-src 'self' 'sha256-${hash.replace(/[+/]/g, '\\$&')}'`))
  build(PROD)
  for (const file of [...pages(DOCS), ...pages(LANDING)]) {
    const inline = [...html(file).matchAll(/<script(?![^>]*(?:src=|application\/ld\+json))[^>]*>([^]*?)<\/script>/g)].map(m => m[1])
    assert.deepEqual(inline, [THEME_SCRIPT], file)
  }
})

test('les schémas Mermaid du guide sont dessinés dans la page', () => {
  const chapters = readSummary().flatMap(g => g.chapters)
  const r = renderChapter('```mermaid\nflowchart LR\n  a[A<br/>b] --> c\n```\n', chapters)
  assert.match(r.html, /<div class="diagram-box"><pre class="mermaid">flowchart LR\n  a\[A&lt;br\/&gt;b\] --&gt; c<\/pre><\/div>/)
  build(PROD)
  assert.ok(existsSync(join(DOCS, 'mermaid.min.js')))
  assert.ok(!existsSync(join(LANDING, 'mermaid.min.js')))
  assert.match(html(join(DOCS, 'presentation', 'index.html')), /<pre class="mermaid">flowchart LR/)
})

test('la landing montre une vraie capture, et le thème se change en haut de chaque page', () => {
  build(PROD)
  const home = html(join(LANDING, 'index.html'))
  for (const theme of ['light', 'dark']) {
    assert.match(home, new RegExp(`src="/shots/overview-${theme}.webp"`))
    assert.ok(existsSync(join(LANDING, 'shots', `overview-${theme}.webp`)))
  }
  assert.match(home, /data-copy="git clone https:\/\/github.com\/[^"]+\.git"/)
  assert.doesNotMatch(home, /Fait par|arnaud/)
  for (const file of [...pages(DOCS), ...pages(LANDING)]) {
    assert.match(html(file).split('</header>')[0], /data-theme-toggle/, file)
  }
})

test('le nginx du conteneur sert chaque site sur son domaine', () => {
  const conf = readFileSync(join(ROOT, 'nginx', 'site.conf'), 'utf8')
  const host = u => new URL(u).host
  const PROD_URLS = { site: 'https://harmony-prox.fr', docs: 'https://docs.harmony-prox.fr' }
  assert.match(conf, new RegExp(`server_name ${host(PROD_URLS.site)};\\s*root /usr/share/nginx/landing;`))
  assert.match(conf, /server_name www.harmony-prox.fr;\s*return 301 https:\/\/harmony-prox.fr\$request_uri;/)
  assert.match(conf, new RegExp(`server_name ${host(PROD_URLS.docs)};\\s*root /usr/share/nginx/docs;`))
})
