# Clients

Si vous hébergez des machines pour d'autres personnes (une association, des clients, d'autres
équipes), Harmony peut leur donner un accès limité à leurs propres machines.

## Créer un client

Page **Clients**, **Nouveau client** : nom, entreprise, e-mail, téléphone, adresse, et une couleur
pour le repérer dans les listes.

Dans la fiche du client :

- **Assigner** des machines : ce sont les seules qu'il verra.
- **Accès** : un identifiant et un mot de passe pour le portail. Sans accès configuré, le client
  ne peut pas se connecter.

## Le portail client

Le client se connecte sur la même page de connexion qu'un admin, avec l'identifiant et le mot de
passe que vous lui avez donnés. Il arrive directement sur son **portail**, et ne peut rien ouvrir
d'autre :

- le nombre de ses machines, en ligne et arrêtées ;
- la liste de ses machines et leur état.

Le portail est en lecture seule.

## Les rapports

Dans la fiche d'un client, on peut prévoir des **rapports** sur ses machines :

- **Fréquence** : quotidien, hebdomadaire ou mensuel ;
- **Contenu** : ce que le rapport présente ;
- **Envoyer par e-mail** : le rapport part à l'adresse du client.

Harmony regarde chaque heure les rapports à envoyer. L'envoi d'e-mails demande d'avoir réglé le
serveur SMTP dans **Réglages** (bouton **Tester la configuration** pour vérifier). L'historique
des rapports envoyés reste téléchargeable dans la fiche du client.

## Les coûts

La page **Coûts** estime ce que coûte chaque machine par mois, à partir de vos propres tarifs :

- prix d'un processeur virtuel par heure ;
- prix d'un Go de mémoire par heure ;
- prix d'un Go de disque par mois ;
- prix de l'électricité (€/kWh) et consommation d'un nœud (W).

Elle affiche le total par cluster, les cinq machines les plus chères, et le détail par machine.
C'est une estimation : elle ne remplace pas une vraie facturation.
