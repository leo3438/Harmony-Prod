# Harmony — Documentation Technique Complète

> Tableau de bord multi-cluster Proxmox avec fonctionnalités sysadmin avancées  
> Version : 1.0.0 | Stack : React 18 + TypeScript + Flask 3 + SQLite

---

## Table des matières

1. [Vue d'ensemble](#1-vue-densemble)
2. [Architecture](#2-architecture)
3. [Stack technique](#3-stack-technique)
4. [Structure du projet](#4-structure-du-projet)
5. [Backend](#5-backend)
6. [Frontend](#6-frontend)
7. [Base de données](#7-base-de-données)
8. [Authentification & Sécurité](#8-authentification--sécurité)
9. [Fonctionnalités — liste complète](#9-fonctionnalités--liste-complète)
10. [API Reference](#10-api-reference)
11. [Configuration](#11-configuration)
12. [Déploiement](#12-déploiement)
13. [Mode démo](#13-mode-démo)

---

## 1. Vue d'ensemble

Harmony est une plateforme web de gestion multi-cluster Proxmox VE conçue pour les équipes sysadmin. Elle centralise la supervision, l'automatisation et la documentation des infrastructures virtualisées.

**Cas d'usage principaux :**
- Gérer plusieurs clusters Proxmox depuis une interface unique
- Surveiller la santé des VMs, nœuds et services
- Documenter les procédures (runbooks) et plans de reprise (DR)
- Suivre les certificats SSL, patches, clés SSH
- Générer des rapports clients et des PDFs d'état de santé
- Permettre à des clients d'accéder à un portail limité à leurs VMs

---

## 2. Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        NAVIGATEUR                           │
│  React 18 + TypeScript + Vite + Tailwind CSS                │
│  Zustand (état global) · React Router v6 · Axios            │
└──────────────────────────┬──────────────────────────────────┘
                           │ HTTP / REST JSON
                           │ WebSocket (terminal SSH, métriques live)
┌──────────────────────────▼──────────────────────────────────┐
│                    BACKEND Flask 3                          │
│  93 Blueprints REST · Flask-CORS · Flask-Sock (WS)          │
│  Authentification JWT Bearer · TOTP 2FA                     │
└──────────┬───────────────────────────────┬──────────────────┘
           │ API Proxmox VE REST           │ SQLite
           │ (HTTPS + token auth)          │ (données locales)
┌──────────▼──────────┐         ┌──────────▼──────────────────┐
│  Cluster Proxmox 1  │  ...    │  harmony.db                  │
│  Cluster Proxmox 2  │         │  27 tables                  │
│  Cluster Proxmox N  │         │  (users, certs, runbooks...) │
└─────────────────────┘         └─────────────────────────────┘
```

### Flux de données

1. Le frontend React effectue des requêtes `axios` vers `/api/*`
2. Le backend Flask interroge l'API Proxmox VE (`:8006`) ou la base SQLite
3. Les données démo sont retournées si aucun cluster n'est connecté
4. Les métriques live transitent par WebSocket (`flask-sock`)

---

## 3. Stack technique

### Frontend

| Technologie | Version | Rôle |
|-------------|---------|------|
| React | 18.x | UI framework |
| TypeScript | 5.x | Typage statique |
| Vite | 5.x | Bundler / dev server |
| Tailwind CSS | 3.x | Styles utilitaires |
| React Router | 6.x | Routing SPA |
| Zustand | 4.x | State management |
| Axios | 1.x | Client HTTP |
| Lucide React | latest | Icônes SVG |
| React Flow | 11.x | Graphe topologie réseau |
| Recharts | 2.x | Graphiques métriques |

### Backend

| Technologie | Version | Rôle |
|-------------|---------|------|
| Python | 3.11+ | Langage |
| Flask | 3.x | Framework web |
| Flask-CORS | 6.x | Cross-Origin |
| Flask-Sock | 0.7 | WebSocket (terminal) |
| Paramiko | 3.x | SSH client |
| Cryptography | 46.x | Chiffrement credentials (Fernet AES-256) |
| PyOTP | 2.9 | TOTP 2FA |
| ReportLab | 4.x | Génération PDF |
| SQLite3 | stdlib | Base de données |
| Requests | 2.x | Client HTTP vers Proxmox |

---

## 4. Structure du projet

```
armony-final/
├── backend/
│   ├── harmony/
│   │   ├── app.py              # Point d'entrée Flask + init WS
│   │   ├── api/                # 93 blueprints REST
│   │   │   ├── __init__.py     # register_blueprints()
│   │   │   ├── auth.py         # Login / JWT
│   │   │   ├── clusters.py     # CRUD clusters
│   │   │   ├── nodes.py        # Nœuds Proxmox
│   │   │   ├── ...             # (voir §5)
│   │   ├── db/
│   │   │   ├── store.py        # Toutes les fonctions SQLite
│   │   │   └── __init__.py     # Exports publics
│   │   └── proxmox/
│   │       └── manager.py      # Pool de connexions Proxmox
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── api/                # Couche Axios (1 fichier par domaine)
│   │   ├── components/         # Composants réutilisables
│   │   │   ├── layout/         # AppLayout, Sidebar, Header
│   │   │   ├── dashboard/      # ClusterCard, MetricsChart, SysadminWidget
│   │   │   ├── onboarding/     # OnboardingWizard
│   │   │   └── ui/             # Toast, CommandPalette, ExportPdfButton
│   │   ├── hooks/              # useSysadminAlerts, useAutoNotifications...
│   │   ├── pages/              # 86 pages React
│   │   ├── store/              # Zustand stores (appStore, authStore)
│   │   └── App.tsx             # Routeur principal
│   ├── vite.config.ts
│   └── tailwind.config.js
├── TECHNICAL.md                # Ce fichier
└── .claude/
    └── launch.json             # Config preview dev server
```

---

## 5. Backend

### Démarrage

```bash
cd backend
pip install -r requirements.txt
python -m flask --app harmony.app run --port 5000
```

### Blueprints par domaine

#### Infrastructure Proxmox
| Fichier | Prefix | Description |
|---------|--------|-------------|
| `clusters.py` | `/api/clusters` | CRUD clusters Proxmox |
| `nodes.py` | `/api/clusters/<id>/nodes` | Nœuds et statut |
| `metrics.py` | `/api/clusters/<id>/metrics` | CPU/RAM/réseau |
| `actions.py` | `/api/clusters/<id>/vms/<vmid>/action` | start/stop/reboot/suspend |
| `migration.py` | `/api/clusters/<id>/migrate` | Migration intra-cluster |
| `crossmigration.py` | `/api/cross-migrate` | Migration inter-cluster |
| `live_migration.py` | `/api/live-migrate` | Migration à chaud |
| `snapshots.py` | `/api/clusters/<id>/vms/<vmid>/snapshots` | Snapshots VM |
| `backups.py` | `/api/clusters/<id>/backups` | Sauvegardes |
| `tasks.py` | `/api/clusters/<id>/tasks` | Tâches Proxmox |
| `rrd.py` | `/api/clusters/<id>/rrd` | Données RRD historiques |

#### Stockage
| Fichier | Prefix | Description |
|---------|--------|-------------|
| `storage.py` | `/api/clusters/<id>/storage` | Stockages Proxmox |
| `ceph.py` | `/api/ceph` | Gestion Ceph |
| `zfs.py` | `/api/zfs` | Pools ZFS |
| `backup_history.py` | `/api/backup-history` | Historique sauvegardes |
| `backup_policies.py` | `/api/backup-policies` | Politiques de backup |
| `backup_calendar.py` | `/api/backup-calendar` | Calendrier backups |
| `backup_verify.py` | `/api/backup-verify` | Vérification intégrité |
| `restore_wizard.py` | `/api/restore` | Assistant restauration |

#### Réseau & Sécurité
| Fichier | Prefix | Description |
|---------|--------|-------------|
| `firewall.py` | `/api/clusters/<id>/firewall` | Firewall Proxmox |
| `networks.py` | `/api/clusters/<id>/networks` | Interfaces réseau |
| `sdn_manager.py` | `/api/sdn` | SDN / VLANs |
| `wireguard.py` | `/api/wireguard` | Tunnels WireGuard |
| `pfsense.py` | `/api/pfsense` | Intégration pfSense |
| `port_scanner.py` | `/api/ports` | Scan de ports |
| `ipam.py` | `/api/ipam` | Gestion adresses IP |
| `credentials.py` | `/api/credentials` | Coffre-fort credentials |
| `ssh_key_inventory.py` | `/api/ssh-keys` | Inventaire clés SSH |
| `ssl_certs.py` | `/api/ssl-certs` | Certificats SSL |

#### Sysadmin Features
| Fichier | Prefix | Description |
|---------|--------|-------------|
| `sla.py` | `/api/sla` | SLA & uptime par VM |
| `patch_manager.py` | `/api/patch` | Patches apt/kernel |
| `config_drift.py` | `/api/config-drift` | Dérive de configuration |
| `hw_health.py` | `/api/hw-health` | Températures & SMART |
| `runbooks_api.py` | `/api/runbooks` | Runbooks CRUD |
| `dr_plans.py` | `/api/dr-plans` | Plans DR CRUD |
| `log_aggregation.py` | `/api/logs` | Agrégation logs multi-VM |
| `systemd_services.py` | `/api/systemd` | Services systemd |
| `process_monitor.py` | `/api/processes` | Processus en cours |
| `package_inventory.py` | `/api/packages` | Inventaire packages |
| `unix_users.py` | `/api/unix-users` | Utilisateurs Unix |
| `cron_manager.py` | `/api/crons` | Cron jobs |
| `cmdb.py` | `/api/cmdb` | CMDB (fiches VMs) |
| `change_log.py` | `/api/changes` | Journal des changements |
| `sysadmin_report.py` | `/api/sysadmin-report` | Rapport PDF sysadmin |

#### Opérations
| Fichier | Prefix | Description |
|---------|--------|-------------|
| `provision.py` | `/api/provision` | Wizard création VM |
| `ansible_api.py` | `/api/ansible` | Exécution Ansible |
| `schedules.py` | `/api/schedules` | Planificateur tâches |
| `maintenance.py` | `/api/maintenance` | Mode maintenance nœuds |
| `rolling_update.py` | `/api/rolling-update` | Mises à jour en roulement |
| `postinstall.py` | `/api/postinstall` | Scripts post-installation |
| `terminal.py` | `/api/terminal` | Terminal SSH WebSocket |
| `vm_notes.py` | `/api/clusters/<id>/vms/<vmid>/notes` | Notes par VM |
| `vm_yaml.py` | `/api/vm-yaml` | Export/import YAML VM |
| `terraform.py` | `/api/terraform` | Export Terraform |

#### Monitoring & Alertes
| Fichier | Prefix | Description |
|---------|--------|-------------|
| `alerts.py` | `/api/clusters/<id>/alerts` | Alertes actives |
| `health_score.py` | `/api/clusters/<id>/health` | Score de santé 0-100 |
| `node_health.py` | `/api/node-health` | Santé détaillée nœuds |
| `notifications.py` | `/api/notifications` | Paramètres notifs |
| `event_webhooks.py` | `/api/webhooks` | Webhooks sortants |
| `timeline.py` | `/api/timeline` | Timeline événements |
| `prometheus.py` | `/api/prometheus` | Métriques Prometheus |
| `logstream.py` | `/api/logstream` | Streaming logs live WS |
| `capacity.py` | `/api/capacity` | Prévisions capacité |

#### Business / Multi-tenant
| Fichier | Prefix | Description |
|---------|--------|-------------|
| `clients.py` | `/api/clients` | CRUD clients |
| `portal.py` | `/api/portal` | Portail client (auth + data) |
| `client_reports.py` | `/api/client-reports` | Rapports PDF clients |
| `reports.py` | `/api/reports` | Rapports planifiés |
| `costs.py` | `/api/costs` | Estimateur de coûts |
| `audit.py` | `/api/audit` | Journal d'audit |

#### Authentification
| Fichier | Prefix | Description |
|---------|--------|-------------|
| `auth.py` | `/api/auth` | Login / token JWT |
| `users.py` | `/api/users` | Gestion utilisateurs |
| `apikeys.py` | `/api/api-keys` | Clés API + RBAC |
| `zammad.py` | `/api/zammad` | Intégration ticketing |

---

## 6. Frontend

### Démarrage

```bash
cd frontend
npm install
npm run dev          # Dev sur :5173
npm run build        # Build production dans dist/
```

### State management (Zustand)

#### `appStore.ts`
```typescript
{
  clusters: Cluster[]          // Clusters Proxmox connectés
  selectedCluster: string|null // Cluster actif
  vms: Record<string, Vm[]>    // VMs par cluster (cache)
  sidebarOpen: boolean         // Sidebar étendue/réduite
  toasts: Toast[]              // Notifications UI
  commandPaletteOpen: boolean  // ⌘K palette
}
```

#### `authStore.ts`
```typescript
{
  user: { username: string, role: string } | null
  token: string | null
  // Persisté dans localStorage clé 'harmony-auth'
}
```

### Hooks personnalisés

| Hook | Description |
|------|-------------|
| `useSysadminAlerts` | Charge SSL/patches/SLA, cache 1 min, alimente badges sidebar |
| `useAutoNotifications` | Surveille en arrière-plan, toasts auto toutes les 5 min |
| `useClusters` | Charge et rafraîchit la liste des clusters |
| `useLiveMetrics` | WebSocket métriques temps réel |
| `usePlugins` | État activé/désactivé des plugins marketplace |

### Pages par catégorie

#### Infrastructure (8 pages)
`Dashboard`, `VirtualMachines`, `VmDetail`, `Nodes`, `Topology`, `HypervisorOverview`, `AddCluster`, `Heatmap`

#### Stockage & Backup (6 pages)
`Storage`, `BackupHistory`, `BackupPolicies`, `BackupCalendar`, `RestoreWizard`, `BackupVerify`

#### Réseau & Sécurité (10 pages)
`Firewall`, `VmFirewallPage`, `NetworkManager`, `SdnManager`, `WireGuard`, `PortScanner`, `CredentialVault`, `ApiKeys`, `OidcSettings`, `IPAM`

#### Sysadmin Features (20 pages)
`SlaOverview`, `PatchManager`, `SslCerts`, `ConfigDrift`, `SshKeyInventory`, `Runbooks`, `DrPlan`, `HwHealth`, `LogAggregation`, `SystemdServices`, `ProcessMonitor`, `PackageInventory`, `UnixUsers`, `CronManager`, `Cmdb`, `ChangeLog`, `NodeHealth`, `NodeMaintenance`, `ServiceInventory`, `PostInstallScripts`

#### Opérations (12 pages)
`Migration`, `CrossMigration`, `LiveMigration`, `Scheduler`, `CreateVmWizard`, `Provision`, `AnsibleRunner`, `RollingUpdate`, `MultiTerminal`, `Terminal`, `VncConsole`, `TerraformExport`

#### Monitoring (8 pages)
`Alerts`, `Tasks`, `LogViewer`, `EventTimeline`, `EventWebhooks`, `Prometheus`, `Capacity`, `ChangeFreeze`

#### Business (6 pages)
`Clients`, `ClientPortal`, `Reports`, `CostEstimator`, `Audit`, `ApiDocs`

#### Paramètres (6 pages)
`Settings`, `Users`, `NotificationSettings`, `TotpSetup`, `ZammadSettings`, `PluginMarketplace`

#### Autres (10 pages)
`Ceph`, `ZfsManager`, `GpuManager`, `Kubernetes`, `KnowledgeBase`, `VmYaml`, `Assistant`, `BackupCalendar`, `TechDocs`, `Login`

---

## 7. Base de données

SQLite — fichier `backend/harmony.db` (créé automatiquement au premier lancement).

### Tables principales

```sql
-- Clusters Proxmox
clusters (id, name, host, port, user, password_enc, type, verify_ssl, created_at)

-- Authentification
users (id, username, password_hash, role, totp_secret, created_at)
api_keys (id, name, key_hash, user_id, permissions, last_used, created_at)

-- VM metadata
vm_notes (id, cluster_id, vmid, body, author, created_at)

-- Sysadmin features
ssl_certificates (id, name, domain, cluster_id, vmid, vm_name, issuer, expires_at,
                  auto_renew, notes, created_at)
ssh_keys (id, name, fingerprint, public_key, cluster_id, vmid, vm_name,
          username, notes, created_at)
runbooks (id, title, description, category, content, tags, created_at, updated_at)
dr_plans (id, name, description, rto_minutes, rpo_minutes, priority, steps,
          vm_names, responsible, last_tested, test_result, created_at)
sla_events (id, cluster_id, vmid, vm_name, event_type, started_at, ended_at,
            downtime_minutes, created_at)
patch_status (id, cluster_id, node, package, current_version, available_version,
              severity, scanned_at)
config_snapshots (id, cluster_id, vmid, vm_name, config, label, snapped_at)
hw_health_cache (id, cluster_id, node, data_json, cached_at)

-- Multi-tenant
clients (id, name, email, company, phone, notes, created_at)
client_vms (client_id, cluster_id, vmid)
client_credentials (id, client_id, username, password_enc, created_at)
scheduled_reports (id, client_id, frequency, format, recipients, last_sent, enabled)

-- Opérations
schedules (id, name, cluster_id, vmid, action, cron_expr, enabled, last_run)
audit_log (id, user, action, resource, detail, ip, created_at)
credentials_vault (id, name, username, password_enc, url, notes, tags, created_at)
knowledge_base (id, title, content, category, tags, created_at, updated_at)
notifications_config (id, type, config_json, enabled, created_at)
```

### Schéma ER simplifié

```
clusters ──< nodes (Proxmox live, non stockés)
clusters ──< ssl_certificates
clusters ──< sla_events
clusters ──< patch_status
clients ──< client_vms >── clusters (via cluster_id+vmid)
clients ──< scheduled_reports
users ──< api_keys
runbooks (standalone)
dr_plans (standalone)
```

---

## 8. Authentification & Sécurité

### Flux d'authentification admin

```
POST /api/auth/login  { username, password }
  → 200 { token: "jwt-string", user: { username, role } }

// Toutes les requêtes suivantes :
Authorization: Bearer <token>
```

### Niveaux d'accès

| Rôle | Accès |
|------|-------|
| `admin` | Accès complet |
| `operator` | Lecture + actions VM, pas de suppression cluster |
| `viewer` | Lecture seule |

### Portail client

```
POST /api/portal/auth  { client_id, password }
  → token portail limité aux VMs assignées au client
```

### Chiffrement

- **Credentials** : AES-256 via Fernet (librairie `cryptography`)
- **Mots de passe** : bcrypt (via `werkzeug.security`)
- **TOTP 2FA** : RFC 6238 via `pyotp`
- **Clés API** : SHA-256 hash stocké en base

---

## 9. Fonctionnalités — liste complète

### 🖥 Infrastructure
- ✅ Gestion multi-cluster Proxmox (N clusters simultanés)
- ✅ VMs & LXC : start/stop/reboot/suspend/delete/clone
- ✅ Création VM avec wizard guidé (CloudInit, templates)
- ✅ Console VNC intégrée (noVNC)
- ✅ Terminal SSH WebSocket multi-VM
- ✅ Migration intra-cluster (Proxmox native)
- ✅ Migration inter-cluster (cross-migration)
- ✅ Migration à chaud (live migration)
- ✅ Rolling update (mise à jour en roulement)
- ✅ Topologie réseau interactive (React Flow)
- ✅ Heatmap CPU/RAM par nœud
- ✅ Multi-hyperviseur (Proxmox + Hyper-V + AWS EC2)

### 💾 Stockage & Backup
- ✅ Gestion stockages Proxmox (local, NFS, Ceph, ZFS)
- ✅ Snapshots VM avec labels
- ✅ Sauvegardes planifiées avec politiques de rétention
- ✅ Historique et calendrier des backups
- ✅ **Restore Wizard** — restauration guidée étape par étape
- ✅ **Vérification d'intégrité** des sauvegardes (checksum + test restore)
- ✅ Gestion Ceph (pools, OSDs, statut)
- ✅ Gestion ZFS (pools, datasets, snapshots)

### 🔐 Réseau & Sécurité
- ✅ Firewall Proxmox (règles clusters/VM)
- ✅ **Firewall VM** — visualisation règles iptables/nftables par VM
- ✅ SDN / VLAN management
- ✅ WireGuard VPN (tunnels, peers)
- ✅ **Port Scanner** — ports ouverts avec détection suspects
- ✅ **Inventaire clés SSH** — gestion centralisée
- ✅ **Certificats SSL** — suivi expiration avec alertes
- ✅ Coffre-fort credentials (chiffrement AES-256)
- ✅ IPAM (gestion adresses IP)
- ✅ Intégration pfSense
- ✅ 2FA TOTP (Google Authenticator)
- ✅ SSO / OIDC
- ✅ RBAC (rôles admin/operator/viewer)
- ✅ Clés API avec permissions granulaires
- ✅ Change Freeze (gel des changements planifié)

### 🛠 Sysadmin Features
- ✅ **SLA & Uptime** — disponibilité par VM sur 7/30/90 jours
- ✅ **Patch Manager** — état apt/kernel par nœud, scan lancé via UI
- ✅ **Config Drift** — détection de dérive + comparateur de snapshots
- ✅ **HW Health** — températures CPU/MB/NVMe + SMART disques
- ✅ **Runbooks** — éditeur markdown, catégories, tags, recherche
- ✅ **Plans DR** — RTO/RPO, étapes, test DR, export PDF
- ✅ **Log Aggregation** — logs multi-VM avec filtres niveau/VM
- ✅ **Services systemd** — état, start/stop/restart par nœud
- ✅ **Process Monitor** — top processus CPU/RAM, kill, auto-refresh 5s
- ✅ **Package Inventory** — packages installés, upgrades, sécurité
- ✅ **Utilisateurs Unix** — comptes, sudo, service accounts, verrouillés
- ✅ **Cron Manager** — CRUD cron jobs par nœud, exécution manuelle
- ✅ **CMDB** — fiche technique par VM (OS, IP, contacts, SLA, dépendances)
- ✅ **Change Log** — journal chronologique des modifications par catégorie/sévérité

### 📊 Monitoring
- ✅ Métriques temps réel (CPU/RAM/réseau/disque) via WebSocket
- ✅ Graphiques historiques RRD (1h/24h/7j/30j)
- ✅ Alertes configurables avec seuils
- ✅ **Score de santé global** (0-100) par cluster et par VM
- ✅ **Widget sysadmin** sur le dashboard (SSL + patches + SLA)
- ✅ **Badges d'alerte** dans la sidebar (compteurs en temps réel)
- ✅ **Notifications push auto** (toasts SSL/patches/SLA toutes les 5 min)
- ✅ Intégration Prometheus/Grafana
- ✅ Timeline d'événements
- ✅ Webhooks sortants (Slack, Teams, custom)
- ✅ Prévisions de capacité

### 🤖 Automatisation
- ✅ Planificateur de tâches (VM actions, snapshots, scripts)
- ✅ Ansible Runner intégré
- ✅ Scripts post-installation par OS
- ✅ Export Terraform (infrastructure as code)
- ✅ Export YAML VM (définition déclarative)
- ✅ Assistant IA (Claude API)
- ✅ Inventaire de services (découverte automatique)

### 👥 Multi-tenant & Business
- ✅ Gestion clients (CRUD, association VMs)
- ✅ Portail client (interface limitée, auth séparée)
- ✅ Rapports PDF planifiés par client (quotidien/hebdo/mensuel)
- ✅ Envoi automatique par email (SMTP configurable)
- ✅ Estimateur de coûts (CPU/RAM/stockage)
- ✅ Intégration Zammad (ticketing)
- ✅ Base de connaissances (wiki interne)

### 🔍 UX & Productivité
- ✅ **Recherche globale ⌘K** — VMs, SSL, SSH, Runbooks, DR, pages
- ✅ **Wizard d'onboarding** (première connexion guidée)
- ✅ **Documentation API** interactive (avec générateur de token)
- ✅ **Export PDF** — rapport sysadmin complet (SSL + Runbooks + DR + SSH)
- ✅ Export CSV VMs
- ✅ Notes par VM avec historique
- ✅ Sidebar avec groupes repliables + plugins
- ✅ Dark mode natif
- ✅ Mobile responsive
- ✅ Marketplace de plugins (activation/désactivation)

---

## 10. API Reference

### Authentification

```http
POST /api/auth/login
Content-Type: application/json

{ "username": "admin", "password": "admin" }

→ 200 { "token": "...", "user": { "username": "admin", "role": "admin" } }
```

Toutes les routes (sauf `/api/auth/login` et `/api/portal/auth`) requièrent :
```http
Authorization: Bearer <token>
```

### Clusters

```http
GET    /api/clusters                    # Liste tous les clusters
POST   /api/clusters                    # Ajouter un cluster
DELETE /api/clusters/<id>               # Supprimer

GET    /api/clusters/<id>/vms           # VMs + LXC
GET    /api/clusters/<id>/nodes         # Nœuds
GET    /api/clusters/<id>/health        # Score santé { cluster_score, nodes, vms }
```

### VMs — Actions

```http
POST /api/clusters/<id>/vms/<vmid>/action
{ "action": "start" | "stop" | "reboot" | "suspend" | "resume" }
```

### Sysadmin

```http
GET  /api/ssl-certs                     # Liste certificats
POST /api/ssl-certs                     # Créer
PUT  /api/ssl-certs/<id>                # Modifier
DEL  /api/ssl-certs/<id>                # Supprimer

GET  /api/sla?cluster_id=&days=30       # Vue SLA
GET  /api/patch/<cluster_id>            # Patches par nœud
POST /api/patch/<cluster_id>/<node>/scan

GET  /api/runbooks                      # Liste
GET  /api/runbooks/<id>
POST /api/runbooks
PUT  /api/runbooks/<id>
DEL  /api/runbooks/<id>

GET  /api/dr-plans
POST /api/dr-plans/<id>/test            # Marquer comme testé

GET  /api/systemd/<cluster>/<node>      # Services systemd
POST /api/systemd/<cluster>/<node>/<svc>/action  { "action": "restart" }

GET  /api/processes/<cluster>/<node>    # Processus top CPU
GET  /api/packages/<cluster>/<node>     # Packages installés
GET  /api/unix-users/<cluster>/<node>   # Utilisateurs Unix
GET  /api/crons/<cluster>               # Cron jobs
GET  /api/ports/<cluster>/<node>        # Ports ouverts
GET  /api/backup-verify/results         # Résultats vérifications
POST /api/backup-verify/verify          # Lancer vérification

GET  /api/cmdb                          # Fiches CMDB
POST /api/cmdb
PUT  /api/cmdb/<id>
DEL  /api/cmdb/<id>

GET  /api/changes                       # Change log
POST /api/changes                       # Enregistrer un changement

GET  /api/sysadmin-report/pdf           # Rapport PDF complet
```

### WebSockets

```
ws://localhost:5000/api/terminal/<cluster_id>/<node>  # Terminal SSH
ws://localhost:5000/api/ws/metrics/<cluster_id>       # Métriques live
ws://localhost:5000/api/logstream/<cluster_id>/<node> # Logs live
```

---

## 11. Configuration

### Variables d'environnement backend

```bash
FLASK_SECRET_KEY=<clé-secrète-forte>     # Signature JWT (requis en prod)
HARMONY_DB_PATH=/data/harmony.db           # Chemin base SQLite (défaut: ./harmony.db)
HARMONY_ENCRYPT_KEY=<fernet-key>          # Clé chiffrement credentials
FLASK_ENV=production                     # Mode production
```

Générer les clés :
```bash
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
python -c "import secrets; print(secrets.token_hex(32))"
```

### Configuration Vite (frontend)

```typescript
// vite.config.ts — proxy API vers backend
server: {
  proxy: {
    '/api': 'http://localhost:5000',
    '/ws':  { target: 'ws://localhost:5000', ws: true }
  }
}
```

### Premier cluster Proxmox

Via `POST /api/clusters` :
```json
{
  "name": "Production",
  "host": "192.168.1.10",
  "port": 8006,
  "user": "root@pam",
  "password": "...",
  "verify_ssl": false
}
```

---

## 12. Déploiement

### Développement

```bash
# Terminal 1 — Backend
cd backend && pip install -r requirements.txt
python -m flask --app harmony.app run --port 5000 --debug

# Terminal 2 — Frontend
cd frontend && npm install && npm run dev
# → http://localhost:5173
```

### Production (recommandé)

```bash
# Build frontend
cd frontend && npm run build
# → dist/ contient les assets statiques

# Backend avec Gunicorn
pip install gunicorn
cd backend
gunicorn -w 4 -k geventwebsocket.gunicorn.workers.GeventWebSocketWorker \
  --bind 0.0.0.0:5000 "harmony.app:create_app()"
```

### Docker (optionnel)

```dockerfile
# Dockerfile backend
FROM python:3.11-slim
WORKDIR /app
COPY backend/requirements.txt .
RUN pip install -r requirements.txt gunicorn
COPY backend/ .
EXPOSE 5000
CMD ["gunicorn", "-w", "2", "-b", "0.0.0.0:5000", "harmony.app:app"]
```

### Nginx (reverse proxy)

```nginx
server {
  listen 443 ssl;
  server_name harmony.example.com;

  # Frontend (fichiers statiques)
  location / {
    root /var/www/harmony/dist;
    try_files $uri $uri/ /index.html;
  }

  # Backend API
  location /api/ {
    proxy_pass http://127.0.0.1:5000;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
  }

  # WebSockets
  location /api/terminal/ {
    proxy_pass http://127.0.0.1:5000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
  }
}
```

---

## 13. Mode démo

Harmony fonctionne **sans cluster Proxmox connecté**. Chaque endpoint backend retourne des données démo réalistes si aucun cluster n'est accessible.

### Credentials démo

```
Username : admin
Password : admin
Token    : demo-token
```

### Clusters démo (appStore.ts)

```typescript
DEMO_CLUSTERS = [
  { id: 'pve-prod',   name: 'Production',    host: '192.168.1.10', ... },
  { id: 'pve-dev',    name: 'Développement', host: '192.168.1.20', ... },
  { id: 'pve-backup', name: 'Backup / DR',   host: '192.168.1.30', ... },
]
```

### Données démo par feature

| Feature | Démo |
|---------|------|
| VMs | 6 VMs avec CPU/RAM variés |
| SSL | 3 certs dont 1 expiré |
| Patches | 2 nœuds, patches sécurité + bugfix |
| SLA | 5 VMs, uptime 95-99.9% |
| Runbooks | 3 runbooks (incident/maintenance/recovery) |
| DR Plans | 2 plans (production + datacenter) |
| Services | nginx, postgres, redis, docker... |
| Processus | java, node, python3 en top CPU |
| CMDB | 3 fiches (web-prod, db-master, mail) |
| Change Log | 6 entrées récentes |

---

*Documentation générée le 2026-06-02 — Harmony v1.0.0*
