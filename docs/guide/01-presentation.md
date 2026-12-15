# Présentation

Harmony est une interface web libre pour gérer plusieurs clusters Proxmox VE depuis un seul écran. Elle s'installe chez vous et n'a besoin d'aucun service en ligne pour fonctionner.

## Ce que fait Harmony

Proxmox VE a sa propre interface, mais elle montre un cluster à la fois. Harmony réunit tous vos
clusters dans une seule interface, et ajoute ce que Proxmox ne fait pas seul :

- **une vue d'ensemble** de toutes les machines, de tous les nœuds et de toutes les sauvegardes ;
- **des alertes** par e-mail, Telegram ou Slack quand un nœud est trop chargé ;
- **des tâches planifiées** : sauvegardes, snapshots avec rotation, arrêts et démarrages ;
- **le suivi** : disponibilité des machines, journal d'audit, journal des changements, fiches
  d'équipement ;
- **des comptes** avec des rôles (admin, lecture seule, client), la double authentification,
  et la connexion par LDAP ou SSO ;
- **un portail client** : un client ne voit que les machines qui lui sont attribuées.

Harmony sait aussi lire d'autres hyperviseurs (VMware, Hyper-V, XCP-ng, KVM, Docker, AWS EC2),
avec moins de fonctions que pour Proxmox.

## Comment il fonctionne

Harmony est **auto-hébergé** : vous l'installez sur une machine de votre réseau (un petit
serveur, une VM, un conteneur LXC, un Raspberry Pi). Il parle ensuite à vos serveurs Proxmox
par leur API (port 8006), et par SSH pour certaines pages.

Il n'y a pas de compte à créer sur un site : chaque installation est indépendante et ne voit
que les clusters qu'on y ajoute.

```mermaid
flowchart LR
    navigateur[Navigateur] --> harmony[Harmony<br/>sur votre réseau]
    harmony -->|API, port 8006| pve1[Cluster Proxmox 1]
    harmony -->|API, port 8006| pve2[Cluster Proxmox 2]
    harmony -->|SSH, port 22| pve1
```

## Ce qu'il ne fait pas

- Il ne remplace pas l'interface de Proxmox pour tous les réglages : certaines opérations
  (installer un nœud, créer un cluster) se font toujours dans Proxmox.
- Il n'invente pas de données : si un cluster ne répond pas, la page le dit, au lieu d'afficher
  une liste vide ou des chiffres faux.
- Il ne fait pas de HTTPS lui-même : pour y accéder depuis Internet, il faut un proxy devant
  (voir [Installation](02-installation.md#accès-depuis-lextérieur)).
