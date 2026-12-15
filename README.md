# Harmony

[![CI](https://github.com/leo3438/Harmony-Prod/actions/workflows/ci.yml/badge.svg)](https://github.com/leo3438/Harmony-Prod/actions/workflows/ci.yml)

Harmony est une interface web pour gérer plusieurs clusters Proxmox VE depuis un seul endroit :
machines, nœuds, sauvegardes, réseau, alertes et comptes. Elle se connecte aussi, avec moins de
fonctions, à VMware vSphere, KVM/libvirt, XCP-ng, Hyper-V, Docker et AWS EC2.

- Backend : Python 3.11+, Flask, SQLite
- Frontend : React 18, TypeScript, Vite, Tailwind CSS
- Licence MIT, voir [LICENSE](LICENSE)

Pour installer et utiliser Harmony, lire le [guide d'utilisation](docs/guide/README.md). Pour
comprendre le code avant de le modifier, lire [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Installer avec Docker

C'est la méthode conseillée. Elle lance deux conteneurs : le backend et un nginx qui sert
l'interface et transmet les appels à l'API.

```bash
git clone <dépôt> harmony && cd harmony
cp .env.example .env
```

Dans `.env`, remplir au minimum :

- `SECRET_KEY` : la clé qui chiffre les identifiants des clusters (`openssl rand -hex 32`).
  La garder ailleurs que sur le serveur : sans elle, les identifiants enregistrés sont perdus.
- `HARMONY_ADMIN_PASSWORD` : le mot de passe du compte `admin`, 12 caractères minimum.
  Il ne sert qu'au premier démarrage.

Puis :

```bash
docker compose up -d --build
```

L'interface est sur http://localhost:3000. Pour vérifier une installation de bout en bout :
`scripts/test-docker.sh`.

Harmony ne fait pas de HTTPS lui-même. En production, placer un proxy devant (Caddy, Traefik,
nginx) et renseigner `TRUSTED_PROXY` dans `.env` avec son adresse.

### Compte bloqué

Téléphone de double authentification perdu, puis mot de passe oublié :

```bash
docker compose exec backend python manage.py disable-2fa admin
docker compose exec backend python manage.py set-password admin
```

Copie de la base, même pendant qu'Harmony tourne : `python manage.py backup <fichier>`.

## Développer

Il faut Python 3.11+ et Node.js 22+.

```bash
npm install      # installe les hooks Git (commitlint)
npm run dev      # backend et frontend, avec rechargement
```

L'interface est sur http://127.0.0.1:3000, compte `admin` / `admin`. La base de développement est
dans `backend/data-dev` ; la supprimer pour repartir de zéro. Une base créée par une version
d'Harmony antérieure au schéma actuel est refusée au démarrage : supprimer ce dossier.

### Tests

```bash
cd backend && .venv/bin/python -m pytest     # backend (pytest)
cd frontend && npm test                      # frontend (Vitest)
scripts/test-docker.sh                       # images Docker, de bout en bout
cd website && npm test                       # site de présentation et documentation en ligne
```

Toute fonction arrive avec ses tests. Aucun test ne touche un vrai serveur Proxmox.

Le lint repère les erreurs sans lancer le code : Ruff pour le backend (`backend/ruff.toml`), ESLint
pour le frontend (`frontend/eslint.config.js`).

```bash
cd backend && .venv/bin/ruff check .
cd frontend && npm run lint
```

Des hooks Git (Husky, installés par `npm install` à la racine) font ces vérifications au bon moment :

- avant un commit, le lint et les types des parties touchées, en quelques secondes ;
- avant un push, les tests du backend et du frontend s'ils ont changé, en une minute environ ;
- à chaque commit, le format du message (Conventional Commits).

`git commit --no-verify` ou `git push --no-verify` les passent en cas de besoin : la CI les refait.

L'intégration continue (`.github/workflows/ci.yml`) lance le lint et ces quatre suites sur GitHub à chaque push
sur `main` et à chaque pull request, avec Python 3.11 et 3.14, et vérifie les messages de commit des
pull requests.

### Site de présentation

Le dossier `website/` construit la landing et la documentation en ligne à partir de
`docs/guide/`. Voir [website/README.md](website/README.md).

### Commits

Messages en anglais au format Conventional Commits (`type(scope): sujet`). Le hook `commit-msg`
les vérifie.

## Réglages

Avec Docker, ils se mettent dans `.env`. Sans Docker, ce sont des variables d'environnement du
backend (colonne de droite).

| `.env` (Docker) | Variable du backend | Rôle |
|---|---|---|
| `SECRET_KEY` | `HARMONY_SECRET_KEY` | Clé de chiffrement des identifiants, 32 caractères minimum. Obligatoire. |
| `OLD_SECRET_KEY` | `HARMONY_OLD_SECRET_KEY` | Ancienne clé, le temps d'un démarrage, pour en changer. |
| `HARMONY_ADMIN_PASSWORD` | `HARMONY_ADMIN_PASSWORD` | Mot de passe du premier compte `admin`. |
| `TRUSTED_PROXY` | | Adresse IP du proxy placé devant Harmony, pour connaître l'adresse des visiteurs. |
| `FRONTEND_PORT` | | Port de l'interface sur l'hôte (3000). |
| `TZ` | `TZ` | Fuseau horaire, celui des tâches planifiées. |
| `LOG_LEVEL` | `HARMONY_LOG_LEVEL` | `DEBUG`, `INFO`, `WARNING` ou `ERROR`. |
| `CORS_ORIGINS` | `CORS_ORIGINS` | Autres sites autorisés à appeler l'API. Inutile derrière nginx. |
| | `HARMONY_DATA_DIR` | Dossier de la base SQLite (`./data`). |
| | `HARMONY_DEV` | `true` en développement : accepte la clé et le mot de passe par défaut. |
| | `HARMONY_TRUST_PROXY` | `true` derrière un proxy : lire l'adresse du visiteur dans `X-Real-IP`. Docker le règle. |
| | `HARMONY_HOST`, `HARMONY_PORT` | Adresse et port d'écoute du backend (`0.0.0.0`, `5000`). |
| | `HARMONY_AUTH_ENABLED` | `false` ouvre toute l'API sans connexion (avec `VITE_AUTH_ENABLED=false` au build du frontend). Seulement pour un essai isolé. |
| | `ANTHROPIC_API_KEY` | Clé utilisée par la base de connaissances si aucune n'est saisie dans l'interface. |

## Sans Docker

Le backend doit tourner dans **un seul processus** : avec plusieurs, chaque action planifiée
partirait plusieurs fois. `backend/gunicorn.conf.py` le règle déjà.

```bash
cd backend
pip install -r requirements.txt
HARMONY_SECRET_KEY=... HARMONY_ADMIN_PASSWORD=... gunicorn run:app

cd frontend
npm ci && npm run build      # puis servir dist/ avec frontend/nginx/nginx.conf
```
