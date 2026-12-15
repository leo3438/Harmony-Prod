# Dépannage

Les messages d'erreur d'Harmony disent ce qui bloque. Voici les plus courants, avec ce qu'il faut faire.

## Au démarrage

`docker compose logs backend` donne la raison. Les messages qui commencent par **Démarrage
refusé** disent quoi corriger :

| Message | Quoi faire |
|---|---|
| `HARMONY_SECRET_KEY est absente, par défaut, ou trop courte` | Mettre dans `.env` une clé de 32 caractères au moins : `openssl rand -hex 32`. |
| `HARMONY_ADMIN_PASSWORD est requis pour créer le premier compte` | Au tout premier démarrage, mettre un mot de passe de 12 caractères au moins dans `.env`. |
| `Le compte admin … a un mot de passe par défaut` | Le changer : `docker compose exec backend python manage.py set-password <compte>`. |
| `La base … vient d'une autre version d'Harmony` | La base date d'une version trop ancienne. Repartir d'un dossier de données vide. |
| `Identifiants illisibles avec HARMONY_SECRET_KEY` | La clé a changé. Remettre l'ancienne, ou suivre [Changer la clé](12-administration.md#changer-la-clé-de-chiffrement). |
| `TRUSTED_PROXY doit contenir des adresses IP` | Corriger `TRUSTED_PROXY` dans `.env` : des adresses IP séparées par des virgules. |

## À la connexion

| Ce qu'on voit | Cause probable |
|---|---|
| « Trop de tentatives. Réessayez dans … min. » | Plusieurs mauvais mots de passe : attendre le temps indiqué. |
| Code de double authentification refusé | L'heure du téléphone ou du serveur est fausse. Un code ne sert aussi qu'une fois. |
| Tout le monde est déconnecté après une mise à jour | Normal quand la façon de garder les sessions change : se reconnecter. |

## Avec un cluster

| Ce qu'on voit | Cause probable |
|---|---|
| L'ajout du cluster échoue | Le message donne la raison : adresse injoignable depuis Harmony, port 8006 fermé, jeton refusé ou sans droits. |
| « L'identité de … a changé » | Le nœud a été réinstallé ou a changé de certificat. Si c'est normal : **Réglages**, **Identité des serveurs**, **Oublier**. |
| « Non lu : … » en haut d'une page | Ce cluster ou ce nœud ne répond pas. Les autres s'affichent quand même. |
| Une action est refusée avec un message de Proxmox | Le jeton n'a pas les droits nécessaires (voir [Premiers pas](03-premiers-pas.md#quels-droits-donner-)). |
| Une page dit qu'elle ne peut pas lire le nœud | La page passe par SSH : renseigner l'utilisateur et le mot de passe SSH du cluster dans **Réglages**. |
| L'adresse IP d'une VM n'apparaît pas | Installer et démarrer `qemu-guest-agent` dans la VM, et activer l'agent dans ses options Proxmox. |
| « Gel des changements » | Un gel strict est en cours : attendre sa fin, ou le retirer dans **Gel des changements**. |

## Autres cas

| Ce qu'on voit | Cause probable |
|---|---|
| « Accès réservé » | La page est réservée aux admins. Demander ce rôle à un admin. |
| Une page n'existe pas dans le menu | Elle est dans **Toutes les pages**, ou elle dépend d'un plugin à activer dans **Plugins**. |
| Prometheus reçoit une erreur 401 | Il lui faut une clé d'API en lecture seule (page **Prometheus**). |
| Aucune alerte n'arrive par e-mail | Les canaux de notification ne reçoivent pas encore les alertes : utiliser le webhook de la règle ou les webhooks d'événements (voir [Alertes](08-alertes-et-suivi.md#être-prévenu)). |

Si rien ne correspond, `docker compose logs backend` donne en général la raison exacte.
