# Comptes et sécurité

Chaque personne a son propre compte, avec un rôle qui fixe ce qu'elle peut voir et faire.

## Les rôles

Chaque compte Harmony a un rôle :

| Rôle | Ce qu'il peut faire |
|---|---|
| **Admin** | tout : agir sur les machines, régler Harmony, gérer les comptes |
| **Lecture seule** | tout voir, sans rien modifier. Pas d'accès aux secrets, aux consoles, aux terminaux, aux journaux des machines ni aux processus des nœuds |
| **Client** | uniquement son portail (voir [Clients](10-clients.md)) |

Une page réservée aux admins affiche **Accès réservé** pour un compte en lecture seule, avec la
marche à suivre pour obtenir ce droit.

## Gérer les comptes

Page **Comptes Harmony** (admins seulement) : créer un compte (nom, mot de passe, rôle), changer
son rôle ou son mot de passe, couper sa double authentification, le supprimer. Un nouveau compte est en lecture seule
sauf si on choisit admin.

Ne pas confondre avec **Comptes Proxmox** : les utilisateurs et jetons d'API de vos clusters
Proxmox, gérés depuis Harmony.

## Mon compte

Page **Mon compte**, ouverte à tous les rôles :

- **Profil** : nom d'utilisateur, nom affiché, adresse e-mail ;
- **Mot de passe** : 12 caractères minimum. Le changer ferme vos autres sessions ;
- **Double authentification**.

Les comptes LDAP et SSO ne changent pas leur mot de passe ici : il se gère dans l'annuaire ou
chez le fournisseur.

## Double authentification

Avec la double authentification, la connexion demande en plus un code à 6 chiffres, donné par une
application sur votre téléphone (Google Authenticator, Aegis, 2FAS, Bitwarden…).

1. **Mon compte**, **Double authentification**, activer.
2. Scanner le QR code avec l'application.
3. Saisir le code affiché et votre mot de passe pour confirmer.

Activez-la au moins sur les comptes admin.

**Téléphone perdu ?** Un autre admin peut la couper depuis **Comptes Harmony**. Sinon, sur le
serveur :

```bash
docker compose exec backend python manage.py disable-2fa <compte>
```

## Mot de passe oublié

Un autre admin peut en définir un nouveau. Sinon, sur le serveur :

```bash
docker compose exec backend python manage.py set-password <compte>
```

Les deux commandes ferment les sessions ouvertes du compte.

## LDAP et Active Directory

Avec le plugin **LDAP / Active Directory**, les personnes de votre annuaire se connectent avec
leur compte habituel. Réglages dans **Plugins**, bouton **Configurer** : adresse de l'annuaire
(`ldaps://…`, ou `ldap://…` avec StartTLS), base de recherche (Base DN), compte de service qui lit l'annuaire (Bind DN et son
mot de passe), et filtre utilisateur.

- La connexion à l'annuaire est toujours chiffrée.
- À la première connexion, la personne reçoit un compte Harmony **en lecture seule**. Un admin
  peut ensuite changer son rôle.
- Un compte de l'annuaire ne peut jamais prendre la place d'un compte local du même nom.
- Si l'annuaire ne répond pas, les comptes locaux marchent toujours.

⚠️ Une fois le plugin activé, **toute personne de l'annuaire qui correspond au filtre peut entrer**.
Restreignez le filtre utilisateur, par exemple à un groupe.

## Connexion par SSO

Page **Connexion par SSO** : se connecter avec un fournisseur OpenID Connect (Keycloak, Google,
Microsoft, Authentik…). Renseigner l'adresse du fournisseur, l'identifiant et le secret du client,
puis **Tester la connexion**. Un bouton de connexion SSO apparaît alors sur la page de connexion.

Comme pour LDAP, un nouveau compte arrive en lecture seule.

## Clés d'API

Pour qu'un script ou un outil (Prometheus, une tâche automatique) utilise Harmony sans mot de
passe. Page **Clés API**, **Créer une clé** : un nom et un rôle (admin ou lecture seule).

La clé ne s'affiche **qu'une fois** : la copier tout de suite. Elle s'envoie dans l'en-tête
`Authorization: Bearer <clé>`. Une clé ne peut ni créer d'autres clés, ni gérer les comptes.

La page **Documentation de l'API** liste les adresses de l'API, avec un exemple `curl`.

## Coffre des identifiants

Le **Coffre des identifiants** garde des comptes SSH (clé ou mot de passe) et d'autres secrets,
chiffrés dans la base. Ansible y prend ses comptes. Un secret enregistré n'est jamais réaffiché ;
le bouton **Tester** vérifie qu'il fonctionne.

## Ce qu'Harmony fait pour la sécurité

- Les mots de passe et jetons des clusters sont **chiffrés** dans la base, avec la clé
  `SECRET_KEY`.
- Les mots de passe des comptes sont **hachés** : personne ne peut les relire.
- Après plusieurs mauvais mots de passe, la connexion est **bloquée** un moment pour cette adresse
  et ce compte.
- La session vit dans un **cookie** que le code de la page ne peut pas lire, et ne sert à
  modifier quelque chose que depuis l'interface d'Harmony.
- Le **journal d'audit** note chaque action, même refusée.
- Harmony retient l'**identité de chaque serveur** et refuse de se connecter si elle change.
