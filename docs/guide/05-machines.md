# Machines

Les machines virtuelles (VM) et les conteneurs (LXC) de tous les clusters se gèrent depuis les mêmes pages.

## La liste des machines

La page **Machines** montre toutes les VM (QEMU) et tous les conteneurs (LXC) de tous les
clusters, avec leur état, leur charge processeur, leur mémoire, leur disque et depuis quand elles
tournent.

- **Filtrer** : par nom, numéro (VMID) ou tag, et par état.
- **Plusieurs machines à la fois** : cocher les machines, puis choisir **Démarrer**,
  **Redémarrer**, **Arrêter** ou **Snapshot**. Harmony dit pour combien de machines l'action a
  été lancée, et lesquelles l'ont refusée.

Cliquer sur une machine ouvre sa fiche.

## La fiche d'une machine

En haut, les boutons d'état : **Démarrer**, **Redémarrer**, **Arrêter** (arrêt propre, le système
s'éteint lui-même). Le menu **⋯** propose en plus **Forcer l'arrêt** (comme débrancher la prise),
**Mettre en pause**, **Reprendre**, **Cloner** et **Modifier les tags**. Chaque action demande
confirmation.

Les onglets :

| Onglet | Contenu |
|---|---|
| Résumé | courbes de la dernière heure, trois dernières sauvegardes, adresse IP, adresse MAC, disque, démarrage automatique, tags, dernier snapshot, note |
| Métriques | processeur, mémoire, disque et réseau sur 1 heure, 24 heures, 7 jours, 1 mois ou 1 an |
| Disques | les disques de la machine, et leur agrandissement |
| Réseau | les cartes réseau |
| Sauvegardes et snapshots | lancer une sauvegarde, prendre un snapshot, revenir à un snapshot ou le supprimer |
| Pare-feu | les règles de pare-feu de la machine |
| Configuration | la configuration Proxmox, modifiable |

D'autres rubriques sont dans le menu **Plus** : Cloud-init (VM seulement), Tâches planifiées,
Services, Scripts post-install, Notes et Tickets (avec Zammad).

L'**adresse IP** d'une VM n'est connue que si l'agent invité QEMU (`qemu-guest-agent`) tourne dans
la VM. Pour un conteneur, Proxmox la donne toujours.

## Créer une machine

Page **Créer une machine** (ou le bouton du même nom sur la Vue d'ensemble). L'assistant a cinq
étapes :

1. **Type** : VM ou conteneur, cluster et nœud.
2. **Image** : l'image ISO (VM) ou le modèle (conteneur), parmi ceux présents sur le nœud.
3. **Ressources** : processeurs, mémoire, disque, et le stockage qui l'accueille. Seuls les
   stockages qui acceptent ce type de machine sont proposés.
4. **Réseau** : le pont réseau, et l'adresse IP (automatique par DHCP, ou fixe).
5. **Récapitulatif** : vérifier, puis **Créer**.

Proxmox crée la machine en arrière-plan. Son avancement est visible dans **Tâches Proxmox**.

## Cloner

Dans la fiche, menu **⋯**, **Cloner** :

- **Clone complet** : une copie indépendante de tous les disques. Plus long, mais la copie ne
  dépend plus de l'original.
- **Clone lié** : rapide et léger, mais la copie s'appuie sur l'original, qui doit rester un
  modèle (template).

## Déplacer une machine

- **Migration à chaud** : d'un nœud à l'autre du même cluster, sans éteindre la machine. Le
  bouton **Vérifier** demande d'abord à Proxmox si c'est possible, et affiche les raisons d'un
  refus (nœud hors ligne, matériel du nœud utilisé par la VM…). Les disques locaux sont copiés
  pendant la migration.
- **Migration entre clusters** : d'un cluster Proxmox à un autre.
- **Migration entre hyperviseurs** : importer une machine depuis VMware, KVM ou XCP-ng vers
  Proxmox, et inversement.

## Autres pages utiles

- **Pools de ressources** : regrouper des machines et des stockages, comme dans Proxmox.
- **Tâches Proxmox** : tout ce que Proxmox est en train de faire ou a fait, avec le journal de
  chaque tâche.
- **Topologie** : une carte des clusters, nœuds et machines.
- **Terminal** : une session SSH dans le navigateur. **Plusieurs terminaux** en ouvre plusieurs
  côte à côte.
- **Console VNC** : l'écran d'une VM ou d'un conteneur, dans un nouvel onglet.
- **Capacité** : la place qui reste sur chaque nœud, et son évolution.
- **Kubernetes** et **Cartes graphiques** : avec leurs plugins (voir
  [Automatisation et plugins](09-automatisation.md#les-plugins)).

Le terminal, la console et les pages qui modifient les machines sont réservés aux admins.
