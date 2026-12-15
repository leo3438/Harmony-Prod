# Harmony — liste des tâches

On suit l'ordre des étapes. Une tâche est cochée quand le code est fait **et** testé.
**Objectif : une vraie production, sans aucune démo, sur une base neuve.** Le développement ne sert qu'à tester.

🔴 bloquant · 🟠 important · 🟡 confort · 👤 à faire par Arnaud

## Étape 0 — Mise en place
- [x] 0.1 Lancer le projet en local
- [x] 0.2 Renommer Armony en Harmony
- [x] 0.3 Husky + commitlint, règles dans `CLAUDE.md`
- [x] 0.4 `.gitignore` et nettoyage du dépôt
- [x] 0.5 Sauvegarder la base et auditer le projet
- [ ] 0.6 🔴 👤 Changer les accès Proxmox et les mots de passe présents dans l'historique Git — **à faire à la fin, avant la mise en production**
- [x] 0.7 🟠 👤 Décider si on purge l'historique Git : oui, avec git filter-repo (fichiers locaux, base de dev, mot de passe Proxmox, e-mails des auteurs), poussé dans un dépôt GitHub recréé

## Étape 1 — Sécurité
- [x] 1.1 🔴 Exiger la connexion sur toutes les routes API et WebSocket, sauf liste blanche (login, santé, SSO)
- [x] 1.2 🔴 Rôles : réserver l'administration aux admins, limiter les clients à leur portail
- [x] 1.3 🔴 Ne plus renvoyer les secrets 2FA dans les réponses API
- [x] 1.4 🔴 Front : login obligatoire par défaut, retour au login sur erreur 401
- [x] 1.5 🔴 Refuser de démarrer avec une clé ou un mot de passe par défaut hors développement
- [x] 1.6 🔴 Rechiffrer les identifiants existants avec une vraie clé (dépend de 1.5)
- [x] 1.7 🟠 SSO : vérifier le `state`, ne plus créer d'admin d'office, ne plus passer le token dans l'URL, afficher le bouton SSO hors connexion
- [x] 1.8 🟠 Supprimer le mot de passe `harmony` des conteneurs créés
- [x] 1.9 🟠 Clés API : les vérifier vraiment, ou retirer la page
- [x] 1.10 🟠 Limiter les tentatives de connexion
- [x] 1.11 🟠 Vérifier l'identité des serveurs SSH et les certificats TLS
- [x] 1.12 🟡 Protéger `/metrics`
- [x] 1.13 🔴 Journal d'audit : masquer tous les secrets (`ssh_password`, `token_secret`…) et purger ceux déjà enregistrés
- [x] 1.14 🟡 Empêcher la suppression du dernier admin
- [x] 1.15 🟠 Page de gestion des comptes Harmony (aujourd'hui seulement par l'API)
- [x] 1.16 🟠 Chiffrer les secrets 2FA en base, et demander le mot de passe pour activer ou couper la 2FA
- [x] 1.17 🟠 Chiffrer les autres secrets en base (SMTP, Zammad, Kubernetes, pfSense, WireGuard, SSO, clé IA, notifications)
- [x] 1.18 🔴 👤 Définir la vraie `HARMONY_SECRET_KEY` au prochain démarrage sur la vraie base, et la sauvegarder
- [x] 1.19 🟡 Journal d'audit : avec Docker, il note l'adresse de nginx au lieu de celle de l'utilisateur
- [x] 1.20 🟠 LDAP : la page de connexion refuse tout compte sans mot de passe local, le LDAP n'est donc jamais interrogé
- [x] 1.21 🟡 Limite de connexion : derrière un second proxy (HTTPS), tous les visiteurs ont la même adresse pour nginx
- [x] 1.22 🟠 Service worker : la page d'accueil est gardée en cache sans fin, une mise à jour peut ne pas apparaître
- [x] 1.23 🟡 Sessions : les jetons sont en clair en base (n'en garder qu'une empreinte)
- [x] 1.24 🟡 2FA : aucune commande de secours si on perd son téléphone (`manage.py`)
- [x] 1.25 🟡 Hyper-V et Docker distant : vérifier que les identifiants ne passent pas en HTTP sans chiffrement
- [x] 1.26 🔴 Ajouter un cluster Proxmox depuis l'interface ne marche pas : la page n'envoie pas le type de connexion (le mot de passe est perdu), ne propose pas de jeton d'API, et annonce « ajouté avec succès »
- [x] 1.27 🟠 Modifier un cluster depuis l'interface (mot de passe ou jeton changé) : aujourd'hui il faut le retirer et l'ajouter à nouveau
- [x] 1.28 🟠 Journal d'audit : il n'indique pas quel utilisateur (ou quelle clé d'API) a fait l'action
- [x] 1.29 🟡 Journal d'audit : l'ouverture d'un terminal ou d'une console n'y apparaît pas

## Étape 2 — Build et déploiement
- [x] 2.1 🔴 Corriger les 16 erreurs TypeScript
- [x] 2.2 🟠 Corriger les 6 vulnérabilités npm
- [x] 2.3 🟠 Docker : ajouter `.dockerignore`, activer l'authentification, valider le lancement complet
- [x] 2.4 🟠 Nginx : WebSocket sous `/api/` (terminal, VNC)
- [x] 2.5 🟠 Front : retirer `localhost:5000` codé en dur (fait pour les métriques temps réel)
- [x] 2.6 🟡 Script de lancement local durable (port 5050, base de développement)
- [x] 2.7 🟡 Docker : remplacer Node 20, qui n'est plus maintenu
- [x] 2.8 🟠 Docker : vrai serveur web (celui de développement est utilisé) et conteneur sans droits root
- [x] 2.9 🟡 Docker : ajouter les outils que le backend appelle (ping, Ansible, WireGuard)

## Étape 3 — Supprimer la démo
- [x] 3.1 🔴 Supprimer le socle de démo (faux clusters, VM, nœuds et accueil) et empêcher d'en rajouter
- [x] 3.2 🔴 Vérification de backup : vraie vérification
- [x] 3.3 🔴 Restauration : afficher les échecs et utiliser la bonne route Proxmox
- [x] 3.4 🔴 Mise à jour en chaîne : agir vraiment sur le cluster
- [x] 3.5 🔴 Création de VM : ne plus annoncer un succès en cas d'erreur
- [x] 3.6 🟠 Logs, ports, services, processus, patches : erreur au lieu de données inventées
- [x] 3.7 🔴 Retirer les données de démo du reste du backend
- [x] 3.8 🔴 Retirer les données de démo du reste du front
- [x] 3.9 🟠 WireGuard : signaler l'échec d'ajout, de suppression et de démarrage, et refuser les commandes glissées dans les champs
- [x] 3.10 🟠 Erreurs cachées : plus de faux « supprimé » ni de fausse liste vide (pages, pare-feu d'une VM, gel des changements, maintenance)

## Étape 4 — Réparer ce qui est cassé
- [x] 4.1 🔴 Création de VM et conteneurs : un seul assistant, branché sur Proxmox
- [x] 4.2 🔴 Terminal SSH : même protocole des deux côtés, plus de mot de passe dans l'URL
- [x] 4.3 🔴 Changement de mot de passe
- [x] 4.4 🟠 Console VNC : marche en HTTPS, noVNC intégré, plus de ticket dans l'URL
- [x] 4.5 🟠 Webhooks : créer, activer, tester, supprimer ; tous les événements proposés sont vraiment envoyés
- [x] 4.6 🟠 Pools, templates, réseau et Ceph
- [x] 4.7 🟠 Exports Terraform (stockage et réseau écrits en dur) et import YAML (création impossible) ; afficher les clusters illisibles dans la recherche, les coûts et l'IPAM
- [x] 4.8 🟠 Connexion LDAP (faite avec la 1.20)
- [x] 4.9 🟡 Test automatique : chaque appel du front a une route backend
- [x] 4.10 🟠 Ansible : choisir le compte et la clé SSH, sans mot de passe en clair
- [x] 4.11 🔴 Proxmox : se reconnecter quand le ticket expire (2 h), et afficher la vraie raison d'un refus
- [x] 4.12 🟠 CMDB et journal des changements : enregistrer en base (perdus à chaque redémarrage)
- [x] 4.13 🟠 SLA : mesurer vraiment la disponibilité (rien ne l'enregistre, et le calcul lit les événements à l'envers)
- [x] 4.14 🟡 Tâches cron : pouvoir les modifier (la page est en lecture seule, l'ancienne édition ne faisait rien)
- [ ] 4.15 🟠 pfSense : vérifier les appels sur un vrai pfSense (noms de méthodes douteux)
- [x] 4.16 🟡 Zammad : liste de tickets toujours vide, et échec de création de ticket caché
- [x] 4.17 🟠 Migration à chaud : le serveur répond « autorisée » même si Proxmox exclut la cible (la page le corrige, pas l'API)
- [x] 4.18 🟠 Plan de reprise (DR) : le bouton « test » ne teste rien, il marque seulement le plan comme testé
- [x] 4.19 🟡 YAML : simulation avant déploiement (bouton retiré : il déployait pour de vrai)
- [x] 4.20 🟡 Scripts post-installation : historique global (retiré : aucune route côté serveur)
- [x] 4.21 🟠 Gel des changements : bloque toutes les actions sur les VM, y compris si le gel est illisible, et à la bonne heure
- [x] 4.22 🟡 WireGuard : reconfigurer un nœud crée un second serveur, et Harmony continue de lire l'ancien
- [x] 4.23 🟠 Tâches planifiées : sauvegardes réparées, bon jour, bonne heure, et dernier échec affiché
- [x] 4.24 🔴 Migration entre clusters : le VMID libre est cherché sur la destination
- [x] 4.25 🟡 Sauvegardes d'une VM : un stockage illisible est ignoré sans le dire
- [x] 4.26 🔴 Migration entre clusters : la VM arrive sur le nœud choisi, et le pont réseau se choisit
- [x] 4.27 🟠 Migration entre clusters : débit dans la bonne unité, jeton d'API exigé avant de lancer, avertissements et longues migrations bien suivis
- [x] 4.28 🔴 Fiche d'une VM, onglet « Planification » : mêmes tâches que le planificateur, donc vraiment lancées
- [x] 4.29 🟡 Tâches planifiées : les snapshots s'accumulent (aucune rotation), et la fin de la tâche Proxmox n'est pas suivie

## Étape 5 — Qualité et finitions
- [x] 5.1 🟠 Installer Vitest (au plus tard à la première tâche front, 1.4)
- [x] 5.2 🟠 Hooks Husky : lint, types et tests (Ruff et ESLint ajoutés ; lint et types avant le commit, tests avant le push). Trouvé en route : les connexions SQLite ne se fermaient pas, corrigé
- [ ] 5.11 🟡 ESLint : 44 avertissements « react-hooks/exhaustive-deps » (des `useEffect` qui ne listent pas toutes leurs dépendances), à revoir page par page
- [x] 5.3 🟠 Intégration continue : GitHub Actions lance le backend (Python 3.11 et 3.14), le frontend, le site et le test Docker à chaque push et pull request
- [ ] 5.4 🟠 Valider sur un vrai Proxmox de test
- [x] 5.10 🟡 Tests instables : `test_terminal.py::test_bad_credentials_message` échoue parfois au nettoyage du WebSocket (« Bad file descriptor »), et `test_console.py::test_nothing_is_sent_to_an_impostor` a levé une fois une OSError ; vus le 14 décembre 2026. Même erreur le 15 décembre sur `test_password_is_never_logged`. Cause : une course dans simple_websocket au nettoyage des tests (le serveur ferme pendant que le test ferme) ; le code d'Harmony la gérait déjà, les tests la gèrent maintenant aussi (`close_websocket` dans `conftest.py`)
- [ ] 5.7 🟠 Liste des tests à faire à la main pour vérifier toute l'appli (demande d'Arnaud, 14 décembre 2026)
- [ ] 5.8 🟠 Environnement de test sans matériel : docker-compose avec les services annexes (LDAP, Zammad, SSH…) et un Proxmox (une VM, pas un conteneur), pour mener la 5.4 et la 5.7
- [ ] 5.9 🟠 Tests avec un Proxmox installé sur le PC Windows d'Arnaud (pas de mise en ligne d'Harmony : décision du 14 décembre 2026)
- [ ] 5.5 🟡 Découper `store.py` et `VmDetail.tsx`
- [x] 5.6 🟡 Mettre à jour `TECHNICAL.md` et le README (fait avec la 7.6 : `TECHNICAL.md` remplacé par `docs/ARCHITECTURE.md`)

## Étape 6 — Nouvelle interface (à la fin, décision du 10 décembre 2026)
Maquette d'Arnaud : `~/Downloads/Harmony-maquette/` (ouvrir `index.html`).
- [x] 6.1 🟠 Base : couleurs des thèmes clair et sombre, police IBM Plex intégrée à l'appli, menu de gauche, barre du bas sur mobile
- [x] 6.2 🟠 Vue d'ensemble : « À traiter », clusters, activité récente
- [x] 6.3 🟠 Machines : filtres et actions groupées
- [x] 6.4 🟠 Fiche machine, avec confirmation de redémarrage qui rappelle la note
- [x] 6.5 🟠 Recherche ⌘K : machines, actions et toutes les pages hors du menu
- [x] 6.6 🟠 Passer les autres pages aux nouvelles couleurs, mêmes marges et mêmes titres, sans tirets cadratins ni accents oubliés
- [ ] 6.7 🟡 👤 Écrans non dessinés : nœuds, sauvegardes, alertes, réglages, connexion
- [x] 6.8 🟡 Relire les textes des autres pages : mots anglais restants (Backup, Logs, Peer, Endpoint…), majuscules à l'anglaise (« Historique des Backups »), icônes et cartes arrondies de l'ancien style, choix d'un nœud et onglets encore à passer au sélecteur animé (Services systemd, Tâches cron, Processus, Paquets, SDN, Ansible, Capacité, Kubernetes)
- [x] 6.9 🟡 Base de connaissances : onglets à l'ancienne dans l'en-tête (« Articles KB », « Chatbot ») et erreur brute « plugin_disabled » quand le plugin Zammad est coupé (vu le 15 décembre 2026)
- [x] 6.9 🟠 Retours du 14 décembre 2026 : sélecteurs animés en couleur principale, pas de cadre autour d'un contenu seul (listes vides, tableaux), suivi d'étapes de la création de machine, thème en simple icône, icônes Papicons, retrait de « Celles qui ne sont pas dans le menu », vrai profil (nom, e-mail, mot de passe), transitions d'icônes en fondu et flou, effet élastique en bout de liste, cartes à plat dans les cartes
- [x] 6.10 🟡 Messages après une action (enregistrer, tester, copier, erreur) en toasts, y compris sur la page de connexion ; phrase « même hors du menu » retirée de la recherche

## Étape 7 — Remise à plat avant la mise en ligne (demande du 14 décembre 2026)

- [x] 7.1 🔴 Audit de sécurité complet de l'appli (14 décembre 2026) : injection de commandes par le nom de machine (libvirt, Hyper-V, Docker, VMware), secrets des plugins renvoyés par la liste, codes 2FA réutilisables, durée de réponse qui trahissait les comptes, pickle dans la base de connaissances, adresse Zammad non vérifiée, en-têtes de sécurité absents. Test général : aucun secret ne sort par une route de lecture
- [x] 7.10 🟠 Points de sécurité après l'audit : journaux, processus et journal en direct réservés aux admins ; jeton de session seulement en cookie, avec l'en-tête `X-Harmony-Request` contre le CSRF ; Ansible `connection: local` documenté dans `docs/ARCHITECTURE.md`
- [x] 7.11 🟡 Retirer les clés de chiffrement par défaut des anciennes versions (`_LEGACY_KEYS`), inutiles avec une base neuve (7.8)
- [ ] 7.12 👤 Changer le mot de passe root du Proxmox 192.168.1.152 : il était écrit dans des scripts retirés en 7.2, et reste dans l'historique Git
- [x] 7.2 🟠 Retirer ce qui n'a pas de sens ou ne sert à rien (pages, code, dépendances)
- [x] 7.3 🟠 Ranger le dépôt : chaque fichier à sa place, conventions suivies, lisible pour quelqu'un qui reprend le projet
- [x] 7.4 🟠 Retirer les tests inutiles
- [x] 7.5 🟡 Retirer les commentaires trop longs ou qui n'apportent rien
- [x] 7.6 🟠 Refaire la documentation : README et documents d'architecture
- [x] 7.7 🟠 Revue de chaque page : rendu, ergonomie, manques, ordre des éléments
- [x] 7.14 🟠 Pages d'erreur : page introuvable, accès réservé aux admins (au lieu d'un renvoi silencieux à l'accueil), page qui plante
- [x] 7.15 🟠 Envoyer les alertes aux canaux de notification (e-mail, Telegram, Slack de la page Notifications) : aujourd'hui ils se configurent et se testent, mais l'évaluateur d'alertes ne s'en sert pas (seuls le webhook de la règle, les webhooks d'événements et Zammad reçoivent les alertes)
- [x] 7.16 🟡 Deux systèmes de règles d'alerte coexistent : « Alertes » (nœuds, vérifiées chaque minute) et « Règles d'alerte » (machines, vérifiées seulement à la demande). Les fusionner, ou faire surveiller aussi les machines en continu. Fait : une seule page « Alertes », dont les règles portent sur des nœuds ou des machines, vérifiées chaque minute ; les anciennes règles sont reprises par la migration 3
- [x] 7.13 🟡 Suites de la revue des pages : la chronologie montre les requêtes brutes (`POST /api/auth/login`), la topologie affiche deux fois son erreur en dev, les onglets de Migration entre hyperviseurs et de Machines en YAML ne sont pas au style des sélecteurs
- [x] 7.8 🟠 Repartir d'une base de données neuve et tout tester proprement (schéma unique dans `backend/harmony/db/schema.sql`, anciennes bases refusées avec un message clair, migrations héritées retirées)
- [x] 7.9 🟠 ~~Mise en ligne sur Coolify~~ abandonnée le 14 décembre 2026 : Harmony tourne en local, seul le site de présentation sera en ligne (8.3). Reste la commande `manage.py backup`

## Étape 8 — Publication du projet (décision du 14 décembre 2026)

Harmony est un projet d'école. Le code devient public, l'appli tourne en local chez chacun,
et un site en ligne présente le projet avec sa documentation.

- [x] 8.1 🟠 Guide d'utilisation complet, en Markdown dans `docs/guide/` : installation, premiers pas (jeton d'API Proxmox et ses droits, premier cluster), chaque partie de l'appli, comptes et rôles, sauvegarde, mise à jour, dépannage. Il sert de base à la maquette du site et à la doc en ligne
- [x] 8.2 🟠 👤 Maquette de la landing page et de la doc en ligne (Arnaud, à partir de 8.1)
- [x] 8.3 🟠 Site dans `website/` : landing (domaine principal) et documentation générée depuis `docs/guide/` (sous-domaine docs.), deux sites statiques, avec référencement (sitemap, Open Graph, données structurées), mentions légales et aucun service tiers
- [x] 8.8 🟠 👤 Mettre le site en ligne sur le VPS (OVH) : acheter le nom de domaine harmony-prox.fr et le faire pointer vers le VPS (harmony-prox.fr et docs.harmony-prox.fr), construire et copier le site, configurer nginx (voir `website/README.md`)
- [ ] 8.9 🟡 Quand des versions de Proxmox VE auront été essayées (5.9), les indiquer dans `testedProxmox` de `website/site.config.mjs` : la landing affiche alors « Essayé avec Proxmox VE … » au lieu de « Pour Proxmox VE »
- [ ] 8.4 🟠 Images Docker publiées automatiquement sur ghcr.io à chaque version : l'installation se fait sans construire l'appli
- [ ] 8.5 🟡 Numéros de version et notes de mise à jour (`CHANGELOG.md`, versions taguées dans Git)
- [ ] 8.6 🔴 👤 Avant de rendre le dépôt public : faire 0.6 et 0.7 (mots de passe dans l'historique Git), et vérifier qu'aucun autre secret n'y reste
- [ ] 8.7 🟠 👤 Rendre le dépôt public, avec une licence et un README de présentation (captures d'écran)
