# Automatisation et plugins

Les tâches répétitives peuvent être planifiées ou décrites dans un fichier, et des plugins ajoutent des fonctions optionnelles.

## Tâches planifiées

Une tâche planifiée lance une action sur une machine, à heure fixe, certains jours de la semaine.
Actions possibles : **Démarrer**, **Arrêter** (forcé), **Arrêt propre**, **Redémarrer**,
**Snapshot**, **Backup**.

- Pour une machine : dans sa fiche, rubrique **Tâches planifiées** (menu **Plus**).
- Pour toutes : page **Planificateur**.

L'heure est celle du serveur Harmony (réglage `TZ`). Une tâche de snapshots garde les 7 derniers
par défaut (de 1 à 100) et supprime les plus anciens ; elle ne touche ni aux snapshots faits à la
main, ni à ceux d'une autre tâche. Si le snapshot échoue, rien n'est supprimé.

Harmony suit chaque tâche jusqu'à sa fin sur Proxmox. La page affiche :

- **En cours sur Proxmox…** pendant l'exécution ;
- **Dernier échec** avec la raison, si Proxmox a refusé ou raté l'action (disque plein…) ;
- **Résultat inconnu**, si Harmony a redémarré pendant la tâche.

Une tâche manquée pendant qu'Harmony était arrêté n'est pas rattrapée au redémarrage.

## Ansible

Avec le plugin **Ansible**, on écrit des playbooks dans Harmony et on les lance sur des machines.

1. Ajouter d'abord un compte SSH dans le **Coffre des identifiants** (clé ou mot de passe).
2. Page **Ansible**, **Nouveau playbook** : un nom et le contenu YAML.
3. **Exécuter** : choisir les machines (noms ou adresses IP) et le compte SSH du coffre.
4. Le résultat s'affiche quand le playbook est fini.

La clé ou le mot de passe ne sont jamais écrits dans la commande ni dans la base. S'ils
apparaissent dans la sortie d'une tâche, ils sont remplacés par `***`.

Pour lancer un playbook sur le serveur Harmony lui-même, mettre `connection: local` dans le
playbook. Il tourne alors dans le conteneur d'Harmony, avec ses droits : réservez le rôle admin à
des personnes de confiance.

## Scripts post-installation

La page **Scripts post-installation** garde des scripts à lancer sur une machine juste après sa
création (installer des paquets, créer des comptes…), par SSH ou par cloud-init. On les lance
depuis la fiche de la machine, rubrique **Scripts post-install**.

La page montre l'historique des 100 derniers lancements : date, script, machine, méthode et
résultat. Cliquer sur une ligne affiche la sortie complète.

## Machines en YAML

Pour décrire des machines dans un fichier et les recréer à l'identique :

- **Exporter** : les machines d'un cluster, en YAML.
- **Importer** : coller un YAML, puis **Simuler**. La simulation vérifie chaque machine sans rien
  créer : nœud allumé, stockage compatible, pont réseau, image présente, numéro libre.
- **Déployer** ne s'active qu'après une simulation réussie du même texte, sur le même cluster. Si
  une seule machine pose problème, rien n'est créé.

Les mots de passe des conteneurs ne sont jamais exportés. Pour réimporter un fichier exporté,
retirer les `vmid` déjà pris.

## Export Terraform

Page **Export Terraform** : génère un fichier `main.tf` qui décrit les machines d'un cluster,
pour le provider Terraform de Proxmox. Les machines qu'Harmony n'arrive pas à décrire sont
signalées avec la raison.

## Inventaire des services

Dans la fiche d'une machine, rubrique **Services**, Harmony se connecte en SSH à la machine et
relève les services qui y tournent. La page **Inventaire des services** réunit ces relevés.

## Intégrations

| Page | Rôle |
|---|---|
| Zammad | crée des tickets dans Zammad : sur alerte, sur maintenance, ou depuis la fiche d'une machine. Liste les tickets ouverts par Harmony (tag `harmony`) |
| Base de connaissances | indexe les tickets Zammad et permet d'y chercher, et de générer des articles. Demande un modèle de langage : Claude (clé d'API Anthropic) ou Ollama, installé chez vous |
| Assistant | répond à des questions sur votre infrastructure, avec le modèle de langage réglé dans la base de connaissances |
| Prometheus | donne la configuration pour que Prometheus lise les métriques d'Harmony sur `/metrics`, avec une clé d'API en lecture seule |
| Rapports | exporte l'inventaire des machines et des nœuds en CSV |

## Les plugins

Certaines fonctions sont des **plugins**, désactivés au départ. On les active dans la page
**Plugins** ; leurs pages apparaissent alors dans **Toutes les pages** et dans la recherche.

| Plugin | Ce qu'il ajoute |
|---|---|
| Ansible | la page Ansible |
| GPU Passthrough | la page Cartes graphiques : attribuer une carte PCI à une VM |
| IPAM | la page Adresses IP |
| Base de connaissances | la base de connaissances (avec Zammad) |
| Kubernetes | la page Kubernetes : déclarer des clusters Kubernetes et voir leurs pods |
| LDAP / Active Directory | la connexion avec les comptes d'un annuaire (voir [Comptes](11-comptes-et-securite.md#ldap-et-active-directory)) |
| pfSense | un onglet pfSense dans la fiche d'une VM pfSense |
| Rapports | la page Rapports |
| SDN / VLAN | la page Réseau et VLAN |
| WireGuard | la page WireGuard |
| Zammad | la page Zammad, et les tickets dans les fiches des machines |

Certains plugins ont des réglages (bouton **Configurer**). Les mots de passe et jetons qu'on y
saisit ne sont jamais réaffichés.
