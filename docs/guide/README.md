# Guide d'utilisation d'Harmony

Harmony est une interface web pour gérer plusieurs clusters Proxmox VE au même endroit : machines,
nœuds, sauvegardes, alertes, réseau, comptes. Ce guide explique comment l'installer et s'en servir.

## Démarrer

1. [Présentation](01-presentation.md) : ce que fait Harmony, et ce qu'il ne fait pas.
2. [Installation](02-installation.md) : installer Harmony avec Docker.
3. [Premiers pas](03-premiers-pas.md) : créer un jeton d'API dans Proxmox, ajouter un premier cluster.
4. [Se repérer dans l'interface](04-interface.md) : menu, recherche, thème.

## Utiliser Harmony

5. [Machines](05-machines.md) : voir, démarrer, créer, cloner, migrer.
6. [Sauvegardes et stockage](06-sauvegardes.md) : sauvegardes, snapshots, restauration, plans de reprise.
7. [Nœuds et réseau](07-noeuds-et-reseau.md) : santé, maintenance, mises à jour, pare-feu, VPN.
8. [Alertes et suivi](08-alertes-et-suivi.md) : règles, notifications, disponibilité, journaux.
9. [Automatisation et plugins](09-automatisation.md) : tâches planifiées, Ansible, YAML, Terraform, plugins.
10. [Clients](10-clients.md) : portail client, rapports, coûts.

## Administrer

11. [Comptes et sécurité](11-comptes-et-securite.md) : rôles, double authentification, LDAP, SSO, clés d'API.
12. [Administration](12-administration.md) : sauvegarder la base, mettre à jour, changer la clé.
13. [Dépannage](13-depannage.md) : messages d'erreur courants et quoi faire.

Pour le fonctionnement interne (organisation du code, sécurité, base de données), voir
[docs/ARCHITECTURE.md](../ARCHITECTURE.md).
