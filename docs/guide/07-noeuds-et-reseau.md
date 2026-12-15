# Nœuds et réseau

Les nœuds sont les serveurs physiques des clusters. Harmony suit leur santé et aide à les entretenir sans couper les machines.

## Les nœuds

La page **Nœuds** montre chaque serveur Proxmox : en ligne ou non, et sa charge (processeur,
mémoire, swap, stockage, réseau).

Pour aller plus loin :

| Page | Contenu |
|---|---|
| Santé des nœuds | processeurs, charge moyenne, mémoire, disques, interfaces réseau |
| Santé du matériel | températures et état SMART des disques ; les nœuds au-dessus de 70 °C sont signalés |
| Mises à jour des nœuds | les paquets à mettre à jour sur chaque nœud, d'après le dernier relevé de Proxmox |
| Paquets installés | l'inventaire des paquets de chaque nœud |
| Services systemd | l'état des services de chaque nœud |
| Processus | les processus d'un nœud, avec la possibilité d'en arrêter un |
| Tâches cron | les tâches planifiées du système : ajouter, modifier, supprimer |
| Comptes Unix des nœuds | les comptes système de chaque nœud |

Ces pages passent par SSH (voir [Premiers pas](03-premiers-pas.md#et-le-ssh-)). Les pages
**Processus** et **Journaux des machines** sont réservées aux admins : les lignes de commande et
les journaux peuvent contenir des mots de passe.

### Tâches cron

On ne change qu'une ligne à la fois : les autres lignes et les commentaires de la crontab restent
tels quels. Si la crontab a été modifiée sur le nœud depuis son affichage, Harmony n'écrase rien et
demande de recharger. Le fichier `/etc/crontab` est en lecture seule.

## Maintenance d'un nœud

Avant d'éteindre un nœud (changement de matériel, mise à jour du noyau), il faut déplacer ses
machines. Page **Maintenance des nœuds** :

1. Choisir le nœud et indiquer la raison.
2. Choisir les nœuds qui accueilleront ses machines. La liste des machines à déplacer s'affiche.
3. **Démarrer maintenance** : Harmony migre les machines une à une et montre l'avancement.
4. Faire l'intervention sur le nœud.
5. **Terminer maintenance**.

L'historique des maintenances reste consultable sur la même page.

## Actions en chaîne sur les machines

Pour appliquer la même action à beaucoup de machines sans tout casser d'un coup : **redémarrer**,
prendre un **snapshot**, ou lancer une **commande** dans chaque machine.

Les machines sont traitées par petits groupes, et **la première erreur arrête la suite**. Pour une
commande, une VM doit avoir l'agent invité QEMU ; un conteneur est atteint par SSH via son nœud.

Les sessions sont gardées en mémoire : elles disparaissent si Harmony redémarre.

## Écarts de configuration

Harmony peut relever la configuration d'une machine à un instant (un « relevé »), puis la comparer
plus tard à son état actuel. On voit ainsi ce qui a changé depuis : mémoire, disques, options.
Deux relevés peuvent aussi être comparés entre eux.

## Gel des changements

Pendant une période sensible (examens, mise en production, fêtes), on peut geler les changements.
Page **Gel des changements**, **Nouveau gel** : titre, raison, début, fin, et le type :

- **Strict** : bloque toute action qui modifie une machine (démarrer, créer, restaurer, migrer…).
  Les opérations déjà lancées vont au bout.
- **Souple** : avertit seulement.

Lire reste toujours possible, et une simulation (YAML) aussi.

## Réseau

| Page | Contenu |
|---|---|
| Pare-feu | les règles de pare-feu de Proxmox, par cluster et par machine |
| Interfaces réseau des nœuds | ponts, bonds, VLAN de chaque nœud |
| Réseau et VLAN | zones et réseaux virtuels SDN de Proxmox (plugin SDN) |
| Adresses IP | sous-réseaux, adresses utilisées et réservées (plugin IPAM) |
| WireGuard | un serveur VPN sur un nœud, et ses clients (plugin WireGuard) |
| Ports ouverts | les ports en écoute sur chaque nœud, avec ceux ouverts à tout le réseau |
| Certificats SSL | les certificats à surveiller et leur date d'expiration, saisis à la main |
| Clés SSH | l'inventaire des clés SSH publiques autorisées, saisies à la main |

### WireGuard

Avec le plugin **WireGuard**, Harmony installe un serveur VPN sur un nœud, puis crée un fichier de
configuration (et un QR code pour téléphone) pour chaque client.

- **Modifier la configuration** change le serveur existant (port, réseau, DNS). Les clients déjà
  configurés continuent de marcher.
- Modifier la configuration coupe le VPN quelques secondes.
- Changer de réseau est refusé si des clients n'y entrent plus : les supprimer d'abord.
