# Premiers pas

Une fois Harmony lancé, il reste à se connecter et à lui donner accès à un premier cluster. Cela prend une dizaine de minutes.

## 1. Se connecter

Ouvrir Harmony et se connecter avec `admin` et le mot de passe de `HARMONY_ADMIN_PASSWORD`.

Un court tutoriel s'ouvre à la première connexion. Il se ferme avec « Passer » et ne revient
plus ensuite.

**Première chose à faire** : activer la double authentification sur ce compte, dans
**Mon compte** (voir [Comptes et sécurité](11-comptes-et-securite.md#double-authentification)).

## 2. Créer un jeton d'API dans Proxmox

Harmony se connecte à Proxmox avec un **jeton d'API** plutôt qu'avec un mot de passe : on peut le
retirer à tout moment sans changer de mot de passe.

Dans l'interface de Proxmox :

1. **Datacenter**, puis **Permissions**, puis **API Tokens**, et **Add**.
2. **User** : `root@pam` (ou un utilisateur créé pour Harmony, voir plus bas).
3. **Token ID** : `harmony`.
4. Décocher **Privilege Separation** : le jeton a alors les droits de son utilisateur.
5. Valider. Proxmox affiche le **secret** du jeton **une seule fois** : le copier tout de suite.

L'identifiant complet du jeton est `root@pam!harmony`.

### Quels droits donner ?

- **Pour tout faire depuis Harmony** (démarrer, créer, sauvegarder, migrer) : le jeton de
  `root@pam`, ou un utilisateur dédié avec le rôle **Administrator** sur `/`.
- **Pour seulement regarder** : un utilisateur dédié avec le rôle **PVEAuditor** sur `/`. Harmony
  affiche tout, et chaque action refusée par Proxmox s'affiche avec la raison donnée par Proxmox.

Pour un utilisateur dédié : **Datacenter**, **Permissions**, **Users**, **Add** (realm
`Proxmox VE authentication server`), puis **Permissions**, **Add**, **User Permission**, chemin `/`
et le rôle choisi. Créer ensuite le jeton pour cet utilisateur.

### Et le SSH ?

Certaines pages passent par SSH sur les nœuds, car l'API de Proxmox ne donne pas ces
informations : services systemd, paquets installés, processus, tâches cron, santé du matériel,
comptes Unix, journaux des machines, ports ouverts, vérification des sauvegardes, actions
en chaîne sur les conteneurs et WireGuard. Pour elles, Harmony a besoin en plus d'un utilisateur SSH et de son
mot de passe (en général `root`). Ils se donnent dans le même formulaire, et sont facultatifs :
sans eux, ces pages disent qu'elles ne peuvent pas lire le nœud.

La page **Terminal** est à part : elle demande l'adresse et le compte à chaque connexion.

## 3. Ajouter le cluster

Dans Harmony : **Réglages**, puis **Ajouter un hyperviseur** (ou la page **Ajouter un cluster**).

1. Type : **Proxmox VE**.
2. **Nom** : celui qui s'affichera dans Harmony, par exemple `Maison` ou `Production`.
3. **Hôte / IP** : l'adresse d'un des nœuds du cluster. **Port** : `8006`.
4. **Connexion** : **Jeton d'API (conseillé)**, puis l'identifiant (`root@pam!harmony`) et le
   secret du jeton.
5. Facultatif : utilisateur et mot de passe SSH, pour les pages qui en ont besoin.
6. Valider.

Harmony teste la connexion avant d'enregistrer. Si elle échoue, rien n'est enregistré et le
message dit pourquoi (adresse injoignable, jeton refusé, droits insuffisants).

### L'identité des serveurs

Proxmox signe lui-même son certificat HTTPS, et la clé SSH d'un nœud n'est garantie par aucune
autorité. Harmony retient donc le certificat et la clé SSH présentés à la première connexion, puis
refuse de se connecter s'ils changent : soit le serveur a été réinstallé, soit quelqu'un se fait
passer pour lui.

Si le changement est normal (nœud réinstallé, nouveau certificat), aller dans **Réglages**,
section **Identité des serveurs**, et cliquer sur **Oublier** à côté du serveur. Harmony retiendra
la nouvelle identité à la connexion suivante.

## 4. Et ensuite ?

- Parcourir vos machines dans **Machines** ([guide](05-machines.md)).
- Créer quelques règles d'alerte, et choisir comment être prévenu
  ([guide](08-alertes-et-suivi.md)).
- Créer les comptes de vos collègues dans **Comptes Harmony**
  ([guide](11-comptes-et-securite.md)).
- Ajouter d'autres clusters de la même façon. Toutes les pages les montrent ensemble, et un
  sélecteur en haut des pages permet d'en choisir un.
