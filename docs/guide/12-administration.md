# Administration

Ce chapitre s'adresse à la personne qui a installé Harmony : réglages, sauvegarde de la base, mise à jour et changement de clé.

## Réglages

La page **Réglages** (admins seulement) regroupe :

- **Hyperviseurs** : les clusters connectés. Ajouter, modifier (crayon) ou retirer un cluster.
  Pour modifier, un mot de passe laissé vide garde l'ancien. Si l'adresse, le port ou la
  vérification du certificat change, il faut ressaisir les secrets, pour ne pas les envoyer à un
  autre serveur.
- **Configuration SMTP** : le serveur d'e-mail, pour les rapports clients.
- **Identité des serveurs** : les certificats et clés SSH retenus (voir
  [Premiers pas](03-premiers-pas.md#lidentité-des-serveurs)).
- **À propos** : la version d'Harmony et sa licence.

## Sauvegarder Harmony

Toutes les données d'Harmony (clusters, comptes, règles, fiches, historique) sont dans une base
SQLite, dans le volume Docker `harmony-data`. Pour en faire une copie, même pendant qu'Harmony
tourne :

```bash
docker compose exec backend python manage.py backup /app/data/sauvegarde.db
docker compose cp backend:/app/data/sauvegarde.db ./harmony-$(date +%F).db
docker compose exec backend rm /app/data/sauvegarde.db
```

⚠️ Une copie de la base ne sert à rien sans la clé `SECRET_KEY` : les identifiants des clusters y
sont chiffrés avec elle. Gardez les deux ensemble, à l'abri.

### Restaurer une copie

```bash
docker compose down
docker compose run --rm --no-deps -v "$PWD":/copie backend \
  sh -c 'rm -f /app/data/harmony.db-* && cp /copie/harmony-AAAA-MM-JJ.db /app/data/harmony.db'
docker compose up -d
```

Avec la même `SECRET_KEY` que la base copiée.

## Mettre à jour

```bash
cd harmony
docker compose exec backend python manage.py backup /app/data/avant-mise-a-jour.db
git pull
docker compose up -d --build
```

Au démarrage, Harmony fait évoluer sa base si la nouvelle version le demande. Une base créée par
une version trop ancienne (antérieure au schéma actuel) est refusée avec un message clair, sans
être modifiée.

## Changer la clé de chiffrement

Si la clé a fuité, ou pour la renouveler :

1. Dans `.env`, mettre la clé actuelle dans `OLD_SECRET_KEY`, et une nouvelle dans `SECRET_KEY`
   (`openssl rand -hex 32`).
2. `docker compose up -d` : au démarrage, Harmony rechiffre tous les secrets avec la nouvelle clé.
3. Vider `OLD_SECRET_KEY`, puis `docker compose up -d` à nouveau.

Si la clé est perdue, les identifiants enregistrés sont perdus : il faut repartir d'une base vide
et ajouter les clusters de nouveau.

## Journaux d'Harmony

```bash
docker compose logs -f backend    # le serveur
docker compose logs -f frontend   # nginx, qui sert l'interface
```

Pour plus de détails, mettre `LOG_LEVEL=DEBUG` dans `.env`, puis `docker compose up -d`.
