# Site d'Harmony

Deux sites statiques, construits à partir de ce dossier :

| Site | Contenu | Source |
|---|---|---|
| `dist/landing` | la page de présentation et les mentions légales, sur le domaine principal | `src/landing.html` |
| `dist/docs` | la documentation, sur le sous-domaine `docs.` | `docs/guide/*.md`, à la racine du dépôt |

La documentation n'est écrite qu'à un endroit : `docs/guide/`. Le site la met en forme, avec un
menu, une recherche et un sommaire par page. Le titre de chaque chapitre doit être le même que
dans `docs/guide/README.md`, sinon le build s'arrête.

## Fichiers

| Fichier | Rôle |
|---|---|
| `build.mjs` | construit les deux sites |
| `site.config.mjs` | adresses, dépôt GitHub, mentions légales |
| `src/landing.html` | contenu de la landing |
| `src/style.css` | style commun aux deux sites, repris de la maquette et de l'appli |
| `src/site.js` | thème, boutons « Copier », recherche, sommaire qui suit la lecture |
| `src/og.html`, `src/og.png` | image affichée quand on partage un lien du site |
| `src/shots/` | captures de l'appli montrées sur la landing, en thème clair et sombre |
| `preview.mjs` | aperçu local |
| `deploy/` | exemple de configuration nginx pour le VPS |
| `build.test.mjs` | tests |

## Essayer en local

```bash
cd website
npm install
npm run preview
```

La landing s'ouvre sur http://localhost:4321 et la documentation sur http://localhost:4322.
L'aperçu applique la même politique de sécurité (CSP) que l'exemple nginx.

Tests : `npm test`.

## Mettre en ligne

### 1. Construire

Le build de mise en ligne demande les vraies adresses des deux sites. Il refuse de produire le site
s'il en manque une.

```bash
cd website
npm ci
SITE_URL=https://harmony.exemple.fr \
DOCS_URL=https://docs.harmony.exemple.fr \
npm run build
```

Les mentions légales sont obligatoires pour un site public en France (loi pour la confiance dans
l'économie numérique, article 6) : les éditeurs, un moyen de les contacter, et l'hébergeur avec son
adresse et son téléphone. Les éditeurs, l'adresse de contact et l'hébergeur (OVH) sont dans
`site.config.mjs`. Les variables `LEGAL_CONTACT`, `LEGAL_HOST_NAME`, `LEGAL_HOST_ADDRESS` et
`LEGAL_HOST_PHONE` remplacent ces valeurs au moment du build.

### 2. Copier sur le VPS

```bash
rsync -a --delete dist/landing/ vps:/var/www/harmony/landing/
rsync -a --delete dist/docs/ vps:/var/www/harmony/docs/
```

### 3. Configurer nginx

Dans `deploy/` :

- `nginx.conf` : les deux sites, à mettre dans `/etc/nginx/sites-available/`, en remplaçant
  `harmony.exemple.fr` par le vrai domaine ;
- `harmony-site.conf` : les réglages communs (HTTPS, en-têtes de sécurité, cache, page 404), à
  mettre dans `/etc/nginx/snippets/`.

Les deux noms de domaine doivent pointer vers l'adresse IP du VPS (enregistrements DNS `A` et
`AAAA`). Les certificats s'obtiennent avec `certbot --nginx -d harmony.exemple.fr -d docs.harmony.exemple.fr`.

Si le VPS passe par Coolify plutôt que par nginx, il suffit d'y créer deux sites statiques qui
servent `dist/landing` et `dist/docs`, et de reprendre les en-têtes de `harmony-site.conf`.

### 4. Vérifier

- Les deux sites s'ouvrent en HTTPS, et l'adresse en HTTP redirige vers HTTPS.
- Une adresse inconnue affiche la page « Page introuvable ».
- `https://harmony.exemple.fr/sitemap.xml` et `https://docs.harmony.exemple.fr/sitemap.xml`
  répondent. Les déclarer dans Google Search Console aide les moteurs de recherche à trouver
  toutes les pages.
- La console du navigateur n'affiche aucune erreur de CSP.

## Référencement

Chaque page a un titre et une description propres, une adresse canonique, les balises de partage
(Open Graph), et des données structurées (`SoftwareApplication` pour la landing, `TechArticle` pour
chaque chapitre). Les deux sites ont un `sitemap.xml` et un `robots.txt`.

## Vie privée

Le site ne dépose aucun cookie, ne mesure pas l'audience et ne charge rien d'un autre site : les
polices sont copiées depuis `node_modules` au moment du build. Il n'y a donc pas de bandeau de
consentement à prévoir. Ajouter un outil de mesure d'audience ou une police hébergée ailleurs
changerait cela, et les mentions légales seraient à revoir. Un test vérifie qu'aucune page ne
charge de ressource extérieure.

## Schémas

Un bloc ```` ```mermaid ```` du guide devient un schéma sur le site, aux couleurs du thème clair
ou sombre. Mermaid (`node_modules/mermaid/dist/mermaid.min.js`, copié dans le site au build) n'est
chargé que par les pages qui ont un schéma. Sur GitHub, le même bloc est dessiné par GitHub.

## Refaire les captures de la landing

Les captures de `src/shots/` sont celles de la vue d'ensemble de l'appli, en 1280 x 800 pixels avec
une densité de 2, en thème clair et en thème sombre. Elles montrent des données d'exemple, sans nom
réel. Les convertir en WebP, par exemple avec `cwebp -q 85 capture.png -o overview-light.webp`.

## Régénérer l'image de partage

Après un changement de `src/og.html`, la capturer en 1200 x 630 pixels dans `src/og.png`, par
exemple avec Chrome :

```bash
google-chrome --headless --hide-scrollbars --allow-file-access-from-files \
  --window-size=1200,630 --screenshot=src/og.png src/og.html
```
