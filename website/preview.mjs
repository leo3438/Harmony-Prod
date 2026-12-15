// Aperçu local : la landing sur le port 4321, la documentation sur le port 4322.

import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const DIST = join(HERE, 'dist')
// Même politique de sécurité que l'exemple nginx, pour voir tout de suite ce qu'elle bloquerait
const CSP = readFileSync(join(HERE, 'deploy', 'harmony-site.conf'), 'utf8').match(/Content-Security-Policy "([^"]+)"/)[1]
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain' }

function serve(dir, port) {
  createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '')
    let file = join(dir, path)
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
    const found = existsSync(file)
    res.writeHead(found ? 200 : 404, {
      'Content-Type': TYPES[extname(found ? file : '.html')] || 'application/octet-stream', 'Content-Security-Policy': CSP })
    res.end(readFileSync(found ? file : join(dir, '404.html')))
  }).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`))
}

serve(join(DIST, 'landing'), 4321)
serve(join(DIST, 'docs'), 4322)
