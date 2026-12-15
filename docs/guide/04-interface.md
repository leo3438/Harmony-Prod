# Se repérer dans l'interface

Toutes les pages d'Harmony suivent la même organisation : le menu à gauche, la recherche en haut, le contenu au centre.

## Le menu

Le menu de gauche montre les pages dont on se sert tous les jours :

- **Vue d'ensemble** : l'état de chaque cluster, la charge (processeur, mémoire, stockage), ce
  qui demande votre attention, et l'activité récente.
- **Machines** : toutes les VM et tous les conteneurs.
- **Nœuds** : les serveurs Proxmox et leur charge.
- **Sauvegardes** : les sauvegardes de toutes les machines.
- **Alertes** : les alertes actives et leur historique.

Le menu donne aussi accès à **Toutes les pages**, aux **Réglages**, à votre compte, au thème
clair ou sombre, et à la déconnexion.

## Toutes les pages

Harmony compte plus de 80 pages. La page **Toutes les pages** les range par thème :

| Thème | Exemples |
|---|---|
| Machines et clusters | créer une machine, pools, migrations, topologie, terminal, console |
| Sauvegardes et stockage | calendrier, vérification, restauration, stockage, plans de reprise |
| Réseau et sécurité | pare-feu, interfaces, adresses IP, certificats, comptes, journal d'audit |
| Exploitation | planificateur, maintenance, mises à jour, services, tâches cron |
| Alertes et suivi | règles d'alerte, notifications, disponibilité, journaux, procédures |
| Automatisation et intégrations | Ansible, YAML, Terraform, Zammad, Prometheus, assistant |
| Clients et documentation | clients, coûts, plugins, documentation de l'API |

Certaines pages n'apparaissent que si leur plugin est activé (voir
[Automatisation et plugins](09-automatisation.md#les-plugins)).

## La recherche

**⌘K** sur Mac, **Ctrl K** sur Windows et Linux, ou le champ **Rechercher** du menu. Elle trouve :

- les pages, par leur nom ou par un mot proche (« backup » trouve Sauvegardes) ;
- les machines, par leur nom ou leur numéro ;
- quelques actions : changer de thème, se déconnecter.

Les flèches du clavier choisissent un résultat, **Entrée** l'ouvre.

## Plusieurs clusters

Les pages montrent tous les clusters ensemble. Celles qui travaillent sur un seul cluster ont un
sélecteur en haut de page. Si un cluster ne répond pas, la page l'indique (« Non lu : … ») et
affiche quand même les autres.

## Les messages

- Le résultat d'une action (enregistré, refusé, copié) s'affiche dans une petite bulle en bas de
  l'écran, qui disparaît seule.
- Un problème qui dure (cluster injoignable, page impossible à charger) reste affiché dans la
  page tant qu'il n'est pas réglé.
- Une action risquée (supprimer, forcer l'arrêt) demande toujours une confirmation.

## Sur téléphone

L'interface s'adapte aux petits écrans : le menu se replie, et les confirmations s'ouvrent par le
bas de l'écran.
