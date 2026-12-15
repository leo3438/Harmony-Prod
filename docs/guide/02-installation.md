# Installation

Harmony s'installe avec Docker sur une machine de votre réseau. Comptez quelques minutes pour la première construction.

## Ce qu'il faut

- Une machine Linux qui reste allumée, sur le même réseau que vos serveurs Proxmox :
  un petit serveur, une VM, un conteneur LXC ou un Raspberry Pi 4 ou 5 (processeurs x86 et ARM).
- **Docker** avec le plugin `compose` ([installer Docker](https://docs.docker.com/engine/install/)).
- Environ 2 Go de mémoire libre pendant la première installation, le temps de construire
  l'interface. Ensuite, Harmony en utilise bien moins.
- **Git**, pour récupérer le projet.

## Installer

```bash
git clone <adresse du dépôt> harmony
cd harmony
cp .env.example .env
```

Ouvrir `.env` et remplir deux valeurs :

- **`SECRET_KEY`** : la clé qui chiffre les mots de passe et jetons enregistrés dans Harmony.
  La générer avec :
  ```bash
  openssl rand -hex 32
  ```
  ⚠️ La garder aussi ailleurs que sur le serveur, par exemple dans un gestionnaire de mots de
  passe. Sans elle, les identifiants enregistrés sont perdus.
- **`HARMONY_ADMIN_PASSWORD`** : le mot de passe du compte `admin`, 12 caractères minimum. Il ne
  sert qu'au tout premier démarrage, pour créer ce compte.

Puis lancer Harmony :

```bash
docker compose up -d --build
```

La première fois, la construction prend quelques minutes. Harmony est prêt quand cette commande
montre les deux services `healthy` :

```bash
docker compose ps
```

## Ouvrir Harmony

Dans un navigateur : `http://<adresse de la machine>:3000`. Se connecter avec le compte `admin`
et le mot de passe choisi. La suite est dans [Premiers pas](03-premiers-pas.md).

Pour utiliser un autre port que 3000, changer `FRONTEND_PORT` dans `.env`, puis relancer
`docker compose up -d`.

## Les autres réglages

Ils se mettent tous dans `.env`. Les principaux :

| Réglage | Rôle |
|---|---|
| `TZ` | Fuseau horaire, celui des tâches planifiées (`Europe/Paris` par défaut). |
| `FRONTEND_PORT` | Port de l'interface (3000). |
| `TRUSTED_PROXY` | Adresse IP du proxy placé devant Harmony, si vous en avez un. |
| `LOG_LEVEL` | Quantité de messages dans les journaux : `INFO` par défaut. |

La liste complète est dans le [README](../../README.md#réglages).

## Accès depuis l'extérieur

Harmony ne fait pas de HTTPS lui-même. Deux façons d'y accéder hors de chez vous :

- **Un VPN** (Tailscale, WireGuard) : le plus simple et le plus sûr. Harmony reste invisible
  d'Internet, et vous l'ouvrez comme si vous étiez chez vous.
- **Un proxy HTTPS** devant Harmony (Caddy, Traefik, nginx) : il obtient le certificat et transmet
  les visiteurs à Harmony. Renseigner alors `TRUSTED_PROXY` avec l'adresse IP du proxy, pour que
  la limite des tentatives de connexion s'applique à chaque visiteur et pas au proxy.

Ne jamais exposer Harmony sur Internet en HTTP simple : le cookie de connexion passerait en clair.
