# Mettre Harmony en ligne avec Coolify

Ce guide part d'un VPS où Coolify (version 4) est déjà installé. À la fin, Harmony est servi en
HTTPS sur ton nom de domaine, et chaque `git push` peut le mettre à jour.

Coolify construit les images à partir du dépôt, avec le fichier `docker-compose.coolify.yml`. Son
proxy (Traefik) obtient le certificat HTTPS et transmet les visiteurs à Harmony. Aucun port
d'Harmony n'est ouvert directement sur le VPS.

## Avant de commencer

- **Un nom de domaine** (ou un sous-domaine, par exemple `harmony.mondomaine.fr`) avec un
  enregistrement DNS `A` qui pointe vers l'adresse IP du VPS. Le certificat HTTPS n'est délivré
  qu'une fois ce DNS en place.
- **De la mémoire pour la construction** : l'interface se construit sur le VPS, ce qui demande
  environ 2 Go de mémoire libre le temps du déploiement. Avec moins, ajouter du swap.
- **L'accès au dépôt** : pour un dépôt GitHub privé, connecter Coolify à GitHub
  (Sources, puis GitHub App) ou ajouter une clé de déploiement.
- **Deux secrets**, à générer sur ton ordinateur et à garder dans un gestionnaire de mots de passe :
  - la clé de chiffrement : `openssl rand -hex 32`. Sans elle, les identifiants des clusters
    enregistrés dans Harmony sont perdus. Ne jamais la changer sans suivre
    [Changer la clé](#changer-la-clé) ;
  - le mot de passe du compte `admin`, 12 caractères minimum.

## 1. Créer la ressource

1. Dans Coolify : **Projects**, choisir un projet (ou en créer un), puis **+ New** et
   **Private Repository (with GitHub App)** (ou **Public Repository**).
2. Choisir le dépôt et la branche `main`.
3. **Build Pack** : `Docker Compose`.
4. **Base Directory** : `/`.
5. **Docker Compose Location** : `/docker-compose.coolify.yml`.
6. Valider. Coolify lit le fichier et affiche les deux services, `backend` et `frontend`.

## 2. Donner le domaine

Dans la ressource, section **Domains** :

- **frontend** : `https://harmony.mondomaine.fr:8080`. Le `:8080` n'apparaît pas dans l'adresse
  publique : il dit seulement à Traefik sur quel port du conteneur envoyer les visiteurs.
- **backend** : laisser vide. Il n'est joignable qu'à travers le frontend.

## 3. Remplir les variables

Section **Environment Variables** :

| Variable | Valeur |
|---|---|
| `SECRET_KEY` | la clé générée plus haut. Obligatoire : Coolify bloque le déploiement sans elle. |
| `HARMONY_ADMIN_PASSWORD` | le mot de passe du compte `admin`. Il ne sert qu'au premier démarrage. |
| `TZ` | fuseau horaire des tâches planifiées (`Europe/Paris` par défaut). |
| `LOG_LEVEL` | `INFO` par défaut. |
| `OLD_SECRET_KEY` | vide. Ne sert qu'à changer de clé. |
| `TRUSTED_PROXY` | laisser la valeur par défaut, voir plus bas. |

## 4. Déployer

Cliquer sur **Deploy**. La première fois, la construction prend quelques minutes. Le déploiement
est réussi quand les deux services sont `healthy`.

Ouvrir ensuite `https://harmony.mondomaine.fr` et se connecter avec `admin` et le mot de passe
choisi. Puis :

1. Supprimer `HARMONY_ADMIN_PASSWORD` des variables de Coolify : le compte existe, la variable ne
   sert plus, et ce mot de passe n'a pas à rester stocké ailleurs.
2. Activer la double authentification sur le compte `admin` (Mon compte).
3. Ajouter les clusters (Paramètres).

Coolify peut redéployer à chaque `git push` sur `main` : option **Auto Deploy** de la ressource,
avec la GitHub App ou un webhook.

## Joindre les serveurs Proxmox

Harmony parle aux clusters depuis le VPS : il lui faut l'API de Proxmox (port 8006) et, pour
certaines pages (services, paquets, cron, terminal), le SSH (port 22) de chaque nœud.

Un Proxmox chez toi n'est pas joignable depuis Internet, et il ne faut pas ouvrir ces ports sur ta
box. Le plus simple est un VPN entre le VPS et le réseau du Proxmox :

- **Tailscale** (le plus rapide à installer) : l'installer sur le VPS (le système, pas un conteneur)
  et sur le nœud Proxmox. Dans Harmony, utiliser ensuite l'adresse Tailscale du nœud
  (`100.x.y.z`). Les conteneurs du VPS passent par le système, donc par le VPN.
- **WireGuard** : même principe, avec une configuration écrite à la main.

Avant d'ajouter un cluster, vérifier depuis le VPS : `curl -k https://<adresse du nœud>:8006`
doit répondre.

## Sauvegarder

Toutes les données sont dans le volume Docker `harmony-data`, que Coolify garde d'un déploiement
à l'autre. Pour en faire une copie, depuis le terminal du VPS :

```bash
docker ps --filter name=backend --format '{{.Names}}'   # nom du conteneur
docker exec <conteneur> python manage.py backup /app/data/sauvegarde.db
docker cp <conteneur>:/app/data/sauvegarde.db ./harmony-$(date +%F).db
docker exec <conteneur> rm /app/data/sauvegarde.db
```

La commande copie la base même pendant qu'Harmony tourne. Une copie ne sert à rien sans
`SECRET_KEY` : les garder ensemble, à l'abri.

Le terminal de Coolify (onglet **Terminal** de la ressource, service `backend`) permet aussi de
lancer `manage.py`, par exemple les commandes de [compte bloqué](../README.md#compte-bloqué).

## Changer la clé

1. Mettre la clé actuelle dans `OLD_SECRET_KEY`, et la nouvelle dans `SECRET_KEY`.
2. Redéployer : au démarrage, Harmony rechiffre les identifiants avec la nouvelle clé.
3. Vider `OLD_SECRET_KEY` et redéployer.

## L'adresse des visiteurs

Harmony limite les tentatives de connexion par visiteur, et note leur adresse dans le journal
d'audit. Derrière Traefik, cette adresse arrive dans l'en-tête `X-Forwarded-For`.

`TRUSTED_PROXY` dit à qui faire confiance pour cet en-tête. Par défaut, ce sont les adresses
privées, où se trouvent les réseaux Docker : comme aucun port n'est publié, seul Traefik peut
joindre le conteneur. Pour être plus strict, mettre le sous-réseau du réseau Docker de la
ressource (`docker network inspect <réseau>`).

Ne pas ajouter de `ports:` au fichier : le conteneur deviendrait joignable sans Traefik, et
n'importe qui pourrait choisir l'adresse notée dans le journal. Un test (`test_compose_files.py`)
le vérifie.

## En cas de problème

Les journaux sont dans l'onglet **Logs** de la ressource, service par service.

| Ce qu'on voit | Cause probable |
|---|---|
| Déploiement bloqué sur une variable requise | `SECRET_KEY` est vide. |
| `backend` redémarre en boucle, journal « Démarrage refusé » | Le message dit quoi corriger : clé trop courte ou par défaut, `HARMONY_ADMIN_PASSWORD` absent au premier démarrage, ou base d'une ancienne version. |
| « Identifiants illisibles avec HARMONY_SECRET_KEY » | La clé a changé. Remettre l'ancienne, ou suivre [Changer la clé](#changer-la-clé). |
| Page « Bad Gateway » | `backend` n'est pas encore `healthy`, ou a planté : voir ses journaux. |
| Connexion acceptée, puis retour à la page de connexion | Le site n'est pas servi en HTTPS : le cookie de session est réservé au HTTPS. Vérifier le domaine (`https://`). |
| Certificat refusé par le navigateur | Le DNS ne pointe pas encore vers le VPS, ou n'est pas propagé. Coolify réessaie seul. |
| L'ajout d'un cluster échoue sur une erreur de connexion | Le VPS ne joint pas le Proxmox : voir [Joindre les serveurs Proxmox](#joindre-les-serveurs-proxmox). |
| Prometheus reçoit 401 sur `/metrics` | Il lui faut une clé d'API en lecture seule (page Prometheus). |
