# Sauvegardes et stockage

Harmony ne remplace pas le système de sauvegarde de Proxmox : il le pilote et le surveille. Les
sauvegardes restent faites par Proxmox (vzdump), sur les stockages de Proxmox ou sur un Proxmox
Backup Server.

## Voir les sauvegardes

La page **Sauvegardes** liste les sauvegardes de toutes les machines : date, machine, stockage,
format, taille. Un filtre choisit le stockage.

Si un stockage ne répond pas (disque réseau débranché, partage hors ligne), la page affiche
**Liste incomplète** et nomme ce stockage, au lieu de faire croire qu'il n'y a pas de sauvegarde.

Le **Calendrier des sauvegardes** montre les mêmes sauvegardes jour par jour : on voit d'un coup
d'œil les jours sans sauvegarde.

## Faire une sauvegarde

- **Une machine** : dans sa fiche, onglet **Sauvegardes et snapshots**. Choisir le stockage et le
  mode : *snapshot* (la machine continue de tourner), *suspend* (pause courte) ou *stop* (machine
  arrêtée pendant la sauvegarde, le plus sûr).
- **Régulièrement** : avec une tâche planifiée (voir
  [Automatisation](09-automatisation.md#tâches-planifiées)).

## Snapshots

Un snapshot fige l'état d'une machine à un instant, pour pouvoir y revenir (avant une mise à jour
par exemple). Ce n'est pas une sauvegarde : il est sur le même disque que la machine, et disparaît
avec lui.

Dans la fiche de la machine, onglet **Sauvegardes et snapshots** : prendre un snapshot, revenir
à un snapshot, ou le supprimer.

Une tâche planifiée de snapshots garde les 7 derniers par défaut (de 1 à 100) et supprime les plus
anciens. Elle ne touche qu'aux snapshots qu'elle a créés.

## Restaurer

Page **Restaurer une sauvegarde** :

1. Choisir le cluster et la sauvegarde.
2. Choisir le nœud, le stockage et le numéro (VMID) de la machine restaurée. Seuls les stockages
   qui acceptent ce type de machine sont proposés.
3. **Lancer la restauration**.

Avec un numéro libre, la sauvegarde devient une nouvelle machine et l'original ne bouge pas. Pour
remplacer une machine existante, il faut cocher l'écrasement, et la machine doit être arrêtée.

On peut aussi restaurer depuis la page **Sauvegardes**, bouton **Restaurer**.

## Vérifier les sauvegardes

Une sauvegarde qu'on n'a jamais relue peut être corrompue sans qu'on le sache. La page
**Vérifier les sauvegardes** relit une archive en entier sur le nœud, par SSH, et contrôle ses
sommes de vérification.

Résultats possibles : **ok**, **corrompue**, ou **échec** (le contrôle n'a pas pu se faire : on ne
sait pas si l'archive est bonne). Pour un Proxmox Backup Server, Harmony reprend le résultat des
contrôles que le serveur fait lui-même.

Ce contrôle ne remplace pas un vrai essai de restauration, de temps en temps.

## Plans de reprise

Un plan de reprise décrit quoi faire si une partie de l'infrastructure tombe : quelles machines,
dans quel ordre, qui s'en occupe. Page **Plans de reprise** :

- **VMs concernées**, **Responsable**, **Priorité**, **Étapes de reprise** ;
- **RTO** : le temps maximal acceptable pour tout remettre en route ;
- **RPO** : la perte de données maximale acceptable, en minutes. Une sauvegarde plus ancienne que
  le RPO ne permet pas de tenir le plan.

Le bouton **Contrôler les sauvegardes** vérifie, pour chaque machine du plan, qu'elle existe et
qu'une sauvegarde non corrompue respecte le RPO. Le détail s'affiche machine par machine. Il ne
restaure rien.

## Stockage

- **Stockage** : chaque stockage de chaque nœud, sa place utilisée et libre, et son contenu
  (bouton **Parcourir le contenu**).
- **Ceph** et **ZFS** : l'état des pools, si vos nœuds en utilisent.
- **Chronologie des événements** : alertes, actions sur les machines, maintenances et migrations,
  dans l'ordre du temps.
