# Alertes et suivi

Harmony surveille les nœuds et les machines en continu et prévient quand un seuil est dépassé. D'autres pages gardent la trace de ce qui s'est passé.

## Les alertes

Une **règle d'alerte** surveille des nœuds ou des machines, au-dessus d'un seuil en pourcentage :

- **Nœuds** : processeur, mémoire, disque ou swap. La règle porte sur un nœud, ou sur tous.
- **Machines** : processeur ou mémoire (Proxmox ne donne pas le disque d'une machine). La règle
  porte sur une machine (son numéro), sur les machines d'un nœud, ou sur toutes. Les modèles
  sont ignorés. Si la machine change de nœud, son alerte la suit.
 Harmony vérifie toutes les règles **chaque minute**. Quand le seuil est
dépassé depuis la durée choisie, une alerte s'ouvre ; elle se ferme seule quand la valeur
repasse sous le seuil.

Page **Alertes** :

- **Actives** : les alertes en cours. Leur nombre s'affiche aussi dans le menu.
- **Historique** : les alertes déjà résolues.
- **Nouvelle règle** : nœuds ou machines, nom, cluster, nœud (vide : tous les nœuds), numéro de
  machine (vide : toutes), métrique, seuil, durée, gravité (avertissement ou critique) et canaux
  à prévenir.

La **durée** évite les fausses alertes : avec « au moins 5 min », un pic de processeur de
quelques secondes ne déclenche rien. Il faut que le seuil reste dépassé à chaque vérification
pendant 5 minutes. Si la valeur repasse sous le seuil entre-temps, l'attente repart de zéro.
Après un redémarrage d'Harmony, elle repart aussi de zéro.

### Être prévenu

Une alerte peut partir de quatre façons :

- **Les canaux de notification** : un e-mail, une conversation Telegram ou un salon Slack.
  On les ajoute une fois dans la page **Notifications**, où le bouton de test envoie un vrai
  message, puis on les coche dans chaque règle (**Prévenir par**). Ils reçoivent un message à
  l'ouverture de l'alerte et un autre à sa fermeture, par exemple :

  > [Harmony] Alerte critique : CPU haut (pve1)
  >
  > Le processeur du nœud pve1 (cluster maison) est à 95 %, au-dessus du seuil de 90 %, depuis
  > au moins 5 min.

  Si un canal ne répond pas, les autres sont quand même prévenus. La raison de l'échec est
  écrite dans le journal du serveur.
- **Le webhook de la règle** : une adresse à remplir dans la règle elle-même. Harmony y envoie
  l'alerte à son ouverture et à sa fermeture, au format Slack, Discord ou générique (JSON).
- **Les webhooks d'événements** (page **Webhooks**) : une adresse qui reçoit les événements
  choisis, dont `alert.fired` (alerte ouverte) et `alert.resolved` (alerte résolue).
- **Un ticket Zammad**, si le plugin Zammad est activé avec l'option « Ticket sur alerte ».

## Les webhooks d'événements

Page **Webhooks**, **Nouveau webhook** : un nom, une adresse, le format (générique, Slack,
Discord), et les événements à envoyer :

| Événements | Quand |
|---|---|
| `vm.start`, `vm.stop`, `vm.shutdown`, `vm.reboot`, `vm.reset`, `vm.suspend`, `vm.resume` | une action sur une machine |
| `vm.snapshot`, `vm.backup`, `vm.clone` | un snapshot, une sauvegarde ou un clone |
| `alert.fired`, `alert.resolved` | une alerte qui s'ouvre ou se ferme |
| `migration.done`, `migration.error` | une migration entre clusters terminée ou ratée |

Les événements `vm.*` partent dès que Proxmox accepte l'action, pas quand elle est finie.

## Disponibilité

La page **Disponibilité** donne la part du temps où chaque machine tournait. Harmony regarde
chaque minute si chaque machine est allumée.

- Les premiers chiffres arrivent après environ deux minutes.
- Un arrêt voulu compte comme une indisponibilité : Harmony ne sait pas s'il était prévu.
- Quand Harmony ou le cluster ne répond pas, ce temps n'est pas compté : on ne sait pas ce qui
  s'est passé. La colonne **Mesuré** donne le temps réellement observé.
- Les machines toujours arrêtées ne comptent pas dans la moyenne.

## Journaux

| Page | Contenu |
|---|---|
| Journal d'audit | chaque action qui modifie quelque chose : qui, quand, depuis quelle adresse, avec quel résultat, même refusée |
| Journal en direct | le journal d'une machine, mis à jour toutes les 3 secondes |
| Journaux des machines | les journaux système de plusieurs machines réunis, filtrables par niveau |
| Tâches Proxmox | les tâches lancées par Proxmox, et le journal de chacune |

Le journal d'audit ne garde jamais les mots de passe ni les secrets envoyés. Il note aussi
l'ouverture d'un terminal ou d'une console, mais pas ce qui y est tapé.

Les journaux des machines et le journal en direct sont réservés aux admins.

## Documenter l'infrastructure

- **Fiches des équipements** : une fiche par machine (système, adresse, propriétaire,
  environnement, criticité, contacts, dépendances, notes).
- **Journal des changements** : noter les interventions (titre, catégorie, gravité, machine,
  ticket). Sans auteur précisé, c'est votre compte qui est noté.
- **Procédures** : des marches à suivre en Markdown, rangées par catégorie et par tags.

Ces trois pages sont enregistrées dans la base d'Harmony, et sauvegardées avec elle.
