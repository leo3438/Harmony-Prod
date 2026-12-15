# Architecture de Harmony

Ce document explique comment le code est organisé et comment une requête le traverse. Il sert à
reprendre le projet : où chercher, où ajouter, quelles règles respecter. L'installation est
décrite dans le [README](../README.md).

## Vue d'ensemble

```mermaid
flowchart LR
  nav[Navigateur] -->|HTTPS via un proxy| nginx
  subgraph Docker
    nginx[nginx<br/>interface + proxy] -->|/api, /ws| flask[Backend Flask<br/>un seul processus]
    flask --> db[(SQLite<br/>harmony.db)]
  end
  flask -->|API REST, port 8006| pve[Clusters Proxmox]
  flask -->|SSH| nodes[Nœuds]
  flask -->|plugins| other[vSphere, libvirt, XCP-ng,<br/>Hyper-V, Docker, AWS]
```

- **nginx** sert l'interface (fichiers statiques de `frontend/dist`) et transmet `/api/` et `/ws/`
  au backend. C'est le seul conteneur qui publie un port.
- **Le backend** parle aux hyperviseurs. Le navigateur ne les contacte jamais directement.
- **SQLite** contient tout ce qu'Harmony retient : comptes, clusters, réglages, historiques.
  Les secrets y sont chiffrés.

Le backend tourne dans **un seul processus** (gunicorn, `workers = 1`, 100 threads). Les tâches de
fond (alertes, planificateur, mesures de disponibilité) sont des threads de ce processus : avec
plusieurs processus, elles partiraient plusieurs fois.

## Dépôt

```
backend/            API Flask
  harmony/          le code
  tests/            tests pytest
  manage.py         commandes de secours (mot de passe, 2FA)
  run.py            point d'entrée (gunicorn run:app, ou python run.py)
frontend/           interface React
  src/              le code
  nginx/            configuration nginx de l'image Docker
scripts/            dev.sh (npm run dev), test-docker.sh
docs/               ce document
docker-compose.yml  les deux conteneurs
TODO.md             la liste des tâches, dans l'ordre
```

## Backend

### Organisation

```
harmony/
  app.py            create_app() : base, clusters, routes, tâches de fond, contrôle d'accès
  settings.py       lecture des variables d'environnement, refus des clés par défaut
  crypto.py         chiffrement des secrets en base
  trust.py          identité des serveurs (certificats TLS et clés SSH retenus)
  freeze.py         gel des changements
  api/              les routes, une par fichier, rangées par thème
  auth/             connexion, sessions, rôles, journal d'audit, limite de tentatives
  db/store.py       toutes les tables et requêtes SQL
  proxmox/          client de l'API Proxmox, gestion des clusters, SSH vers les nœuds
  plugins/          autres hyperviseurs et fonctions optionnelles
  alerts/           évaluation des règles d'alerte, envoi des notifications
  scheduler/        actions planifiées sur les machines
  availability.py   mesure de disponibilité des machines, chaque minute
  migration/        migrations entre hyperviseurs
  reports/          rapports PDF et leur envoi planifié
  integrations/     Zammad, pfSense, base de connaissances
  events/           webhooks émis sur les événements des machines
```

Les routes de `api/` sont rangées comme les pages de l'interface :

| Dossier | Contenu |
|---|---|
| `machines/` | actions, création, clonage, disques, snapshots, migrations, console VNC, métriques |
| `nodes/` | nœuds, terminal SSH, services, paquets, processus, cron, maintenance, planificateur |
| `backups/` | sauvegardes, restauration, vérification, stockage, Ceph, ZFS, plans de reprise |
| `network/` | pare-feu, SDN, IPAM, WireGuard, pfSense, certificats, clés SSH |
| `monitoring/` | alertes, notifications, webhooks, disponibilité, procédures, journal des changements |
| `access/` | connexion, comptes, clés d'API, coffre des identifiants, audit, gel des changements |
| `automation/` | Ansible, Terraform, YAML, scripts post-installation, rapports, plugins, assistant |
| `clients/` | clients, portail client, coûts |

`api/__init__.py` contient la liste `BLUEPRINTS` : une nouvelle route s'y ajoute.

### Trajet d'une requête

1. **nginx** reçoit `/api/...`, ajoute l'adresse du visiteur (`X-Real-IP`) et transmet.
2. **Audit** (`auth/middleware.py`) : chaque requête qui modifie quelque chose (POST, PUT, PATCH,
   DELETE) est notée dans le journal, avec le compte, l'adresse et le résultat, même si elle est refusée ensuite.
3. **Contrôle d'accès** (`auth/guard.py`) : l'interface s'authentifie par le cookie de session
   (`HttpOnly`, le code de la page ne voit jamais le jeton). Pour une requête qui modifie, le
   cookie n'est accepté qu'avec l'en-tête `X-Harmony-Request: 1`, qu'un autre site ne peut pas
   ajouter (protection CSRF). Les scripts utilisent l'en-tête `Authorization: Bearer` avec une
   clé d'API, qui commence par `harmony_`. Les routes publiques sont listées dans `guard.py` ;
   toutes les autres demandent une session.
4. **Rôle** (`auth/roles.py`) : `admin` peut tout, `viewer` lit sans voir les secrets, les
   journaux ni les processus des nœuds, et sans ouvrir de console ; `client` ne voit que son
   portail.
5. **Gel des changements** (`freeze.py`) : pendant un gel, les actions sur les machines sont
   refusées.
6. **La route** lit ou agit. Pour Proxmox, elle demande le client du cluster à
   `proxmox/manager.py`, qui garde une connexion par cluster.

Les erreurs sont renvoyées en JSON `{"error": "..."}`, avec un message lisible par l'utilisateur.
`api/errors.py` les met en forme.

### Parler aux hyperviseurs

- **Proxmox** : `proxmox/client.py` appelle l'API REST (port 8006), avec un jeton d'API ou un
  mot de passe. Certaines pages passent par SSH (`proxmox/ssh_exec.py`, paramiko) : services,
  paquets, processus, cron.
- **Identité des serveurs** : Proxmox signe son propre certificat. Harmony retient celui vu à la
  première connexion et refuse de se connecter s'il change (`trust.py`). Un admin peut l'oublier
  dans les Réglages. Les clés SSH suivent la même règle.
- **Autres hyperviseurs** : `plugins/base.py` définit ce qu'un hyperviseur doit fournir ; chaque
  fichier (`vmware.py`, `libvirt_plugin.py`...) l'implémente.
- **Fonctions optionnelles** : `plugins/manifests/*.json` décrit les plugins activables depuis la
  page Plugins (LDAP, Ansible, Zammad, WireGuard...). Une route de plugin désactivé répond
  `plugin_disabled`.

### Tâches de fond

Lancées par `create_app()`, chacune dans son thread :

| Module | Rythme | Rôle |
|---|---|---|
| `alerts/evaluator.py` | 1 min | compare les métriques aux règles d'alerte, ouvre et ferme les alertes, prévient les canaux de notification |
| `scheduler/runner.py` | 1 min | lance les actions planifiées et suit leur tâche Proxmox |
| `availability.py` | 1 min | note si chaque machine tourne, pour le calcul de disponibilité |
| `reports/scheduler.py` | 1 h | envoie les rapports clients prévus |
| `migration/executor.py` | 5 s | prend les migrations entre hyperviseurs en attente et les exécute |

### Base de données

Un seul fichier SQLite (`HARMONY_DATA_DIR/harmony.db`), lu et écrit par `db/store.py`. Toutes les
tables sont décrites dans `db/schema.sql`, appliqué tel quel à une base vide au premier démarrage.

- **Version** : la base porte un repère Harmony (`PRAGMA application_id`) et un numéro de version
  (`PRAGMA user_version`). Une base sans ce repère, ou d'une version plus récente, est refusée au
  démarrage avec un message clair, sans rien modifier.
- **Changer le schéma** : modifier `schema.sql` pour les bases neuves, et ajouter à la liste
  `MIGRATIONS` de `store.py` le SQL qui fait passer une base existante à la nouvelle version.
  Chaque migration ne s'exécute qu'une fois.

- **Secrets** : mots de passe des clusters, coffre des identifiants, réglages des plugins. Ils
  sont chiffrés avec Fernet (AES), avec une clé tirée de `HARMONY_SECRET_KEY`. Pour changer de
  clé, mettre l'ancienne dans `HARMONY_OLD_SECRET_KEY` le temps d'un démarrage.
- **Mots de passe des comptes** : hachés par werkzeug, jamais stockés en clair.
- **Sessions et clés d'API** : seule leur empreinte SHA-256 est en base. Quelqu'un qui copierait
  la base ne pourrait pas s'en servir pour se connecter.

### Sécurité

- **Double authentification** TOTP (`pyotp`), désactivable en secours par `manage.py`.
- **Limite des tentatives** de connexion par adresse (`auth/throttle.py`).
- **En-têtes de sécurité** posés par nginx (`frontend/nginx/security-headers.inc`) : politique de
  contenu, interdiction d'être affiché dans un cadre, `nosniff`.
- **Conteneurs** sans privilège (`cap_drop: ALL`) ; le backend ne publie aucun port.
- **Commandes** : une valeur envoyée sur un nœud par SSH passe par `shlex.quote` ou une liste
  blanche. `test_plugin_injection.py` vérifie qu'un nom de machine piégé reste un seul argument.
- **Ansible** : un admin lance les playbooks qu'il veut. Avec `connection: local`, un playbook
  s'exécute dans le conteneur d'Harmony lui-même, avec ses droits : il peut lire la base et la
  variable `HARMONY_SECRET_KEY`. C'est voulu (un admin a déjà accès à tout), mais ne donner le
  rôle admin qu'à des personnes de confiance.

## Frontend

### Organisation

```
src/
  App.tsx           toutes les routes
  main.tsx          démarrage, thème, filet en cas d'erreur
  pages/<thème>/    une page par fichier, mêmes thèmes que le backend
  pages/errors/     page introuvable, accès réservé
  api/<thème>/      les appels au backend, typés, un fichier par sujet
  components/       composants partagés (layout, ui, vm, errors...)
  navigation/       pages.ts : liste des pages pour le menu, la recherche et « Toutes les pages »
  store/            état global (zustand) : clusters, toasts, session, rôles
  hooks/            useFetch, useTheme, usePlugins...
  theme/            couleurs
  utils/            formatage, presse-papier, raccourcis
```

### Règles de l'interface

- **Mise en page** : chaque page commence par `<Header>` (`components/layout/Header.tsx`), puis un
  contenu en `px-4 md:px-6 pt-4 pb-16`. Les couleurs passent par les variables CSS de
  `index.css` (`--ink`, `--mut`, `--line`, `--acc`...), qui changent avec le thème.
- **Composants** : boutons `btn` et `btn bp`, champs `field`, sélecteur animé `Segmented`,
  icônes de `components/ui/icon.tsx` (Papicons, sinon lucide).
- **Messages** : le résultat d'un clic s'affiche en toast (`addToast`). Ce qui décrit l'état de
  la page (chargement raté, cluster qui ne répond pas) reste dans la page (`LoadError`).
- **Erreurs** : une adresse inconnue montre « Page introuvable », une page réservée aux admins
  montre « Accès réservé », une page qui plante montre son erreur sans bloquer le menu
  (`components/layout/ErrorBoundary.tsx`).
- **Données** : jamais de données inventées. Une valeur inconnue s'affiche comme inconnue.
- **Textes** : en français, sans tirets cadratins.

### Ajouter une page

1. Créer `src/pages/<thème>/MaPage.tsx`, avec `<Header title="...">`.
2. Ajouter la route dans `App.tsx`.
3. L'ajouter à `navigation/pages.ts`, sans quoi elle n'apparaît ni dans la recherche ni dans
   « Toutes les pages ». Si elle est réservée aux admins, l'ajouter aussi à `store/roles.ts`.
4. Mettre ses appels dans `src/api/<thème>/`. Le test `test_front_routes.py` vérifie que chaque
   appel a sa route côté backend.

## Tests

| Où | Outil | Ce qui est vérifié |
|---|---|---|
| `backend/tests/` | pytest | routes, droits, chiffrement, commandes SSH, tâches de fond |
| `frontend/src/**/*.test.ts(x)` | Vitest | pages, composants, comportement sans serveur |
| `scripts/test-docker.sh` | Docker | images, en-têtes, connexion, playbook Ansible de bout en bout |

Deux tests transversaux méritent d'être connus : `serverDown.test.tsx` ouvre chaque page avec un
serveur qui refuse tout (elle ne doit ni planter ni inventer de données), et
`test_front_routes.py` vérifie que le frontend n'appelle aucune route inexistante.
