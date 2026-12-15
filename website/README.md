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
| `Dockerfile`, `nginx/` | image qui construit le site et sert les deux domaines (Coolify) |
| `build.test.mjs` | tests |

## Essayer en local

```bash
cd website
npm install
npm run preview
```

La landing s'ouvre sur http://localhost:4321 et la documentation sur http://localhost:4322.
L'aperçu applique la même politique de sécurité (CSP) que le nginx du conteneur.

Tests : `npm test`.

## Mettre en ligne

### 1. Construire

Le site est fait pour `harmony-prox.fr` (landing) et `docs.harmony-prox.fr` (documentation) : ces
adresses sont dans `site.config.mjs`, et `SITE_URL` et `DOCS_URL` les remplacent au besoin.

```bash
cd website
npm ci
npm run build
```

Les mentions légales sont obligatoires pour un site public en France (loi pour la confiance dans
l'économie numérique, article 6) : les éditeurs, un moyen de les contacter, et l'hébergeur avec son
adresse et son téléphone. Les éditeurs, l'adresse de contact et l'hébergeur (OVH) sont dans
`site.config.mjs`. Les variables `LEGAL_CONTACT`, `LEGAL_HOST_NAME`, `LEGAL_HOST_ADDRESS` et
`LEGAL_HOST_PHONE` remplacent ces valeurs au moment du build.

### 2. Déployer avec Coolify

Le `Dockerfile` construit le site puis le sert avec nginx, sur le port 8080. nginx choisit le site
d'après le domaine demandé : `harmony-prox.fr` pour la landing, `docs.harmony-prox.fr` pour la
documentation, et `www.harmony-prox.fr` redirige vers `harmony-prox.fr`. Le HTTPS est fourni par
le proxy de Coolify.

Dans Coolify, créer une ressource depuis le dépôt GitHub, branche `main`, avec :

| Réglage | Valeur |
|---|---|
| Build Pack | Dockerfile |
| Base Directory | `/` |
| Dockerfile Location | `/website/Dockerfile` |
| Ports Exposes | `8080` |
| Domains | `https://harmony-prox.fr,https://www.harmony-prox.fr,https://docs.harmony-prox.fr` |

Le site est reconstruit à chaque déploiement : une modification du guide arrive sur la
documentation au déploiement suivant.

Pour essayer l'image en local :

```bash
docker build -f website/Dockerfile -t harmony-site .
docker run --rm -p 8089:8080 harmony-site
curl -H "Host: docs.harmony-prox.fr" http://127.0.0.1:8089/
```

### 3. DNS

Les trois noms doivent pointer vers l'adresse IP du VPS : un enregistrement `A` pour le domaine
lui-même (sous-domaine vide), et un pour `docs` et `www`, ou un enregistrement `*` qui les couvre.
Chez OVH, un domaine neuf a déjà un `A` vers la page d'attente (`213.186.33.5`) et un `TXT` sur
`www` : les remplacer, sinon le `*` ne s'applique pas. Ajouter des enregistrements `AAAA` seulement
si le VPS a une adresse IPv6. Coolify obtient les certificats HTTPS une fois les DNS en place.

### 4. Vérifier

- Les deux sites s'ouvrent en HTTPS, et l'adresse en HTTP redirige vers HTTPS.
- Une adresse inconnue affiche la page « Page introuvable ».
- `https://harmony-prox.fr/sitemap.xml` et `https://docs.harmony-prox.fr/sitemap.xml`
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
