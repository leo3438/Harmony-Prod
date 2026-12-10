# Harmony

Dashboard multi-cluster Proxmox (et multi-hyperviseur) — React + Flask.

## Déploiement rapide

### Docker Compose (recommandé)
```bash
git clone <repo> && cd harmony
cp .env.example .env   # éditer HARMONY_ADMIN_PASSWORD et SECRET_KEY
docker compose up -d --build
```
Accès : http://localhost:3000, compte `admin`. Vérifier l'installation : `scripts/test-docker.sh`

Bloqué dehors ? Téléphone perdu, puis mot de passe oublié :
```bash
docker compose exec backend python manage.py disable-2fa admin
docker compose exec backend python manage.py set-password admin
```

### En local (développement)
```bash
npm run dev
```
Accès : http://127.0.0.1:3000, `admin` / `admin`. La base de développement est dans `backend/data-dev`.
Pour repartir de zéro, supprimer ce dossier.

### Raspberry Pi / LXC
```bash
# Backend
cd backend
pip install -r requirements.txt
HARMONY_SECRET_KEY=... HARMONY_ADMIN_PASSWORD=... gunicorn run:app &   # un seul processus : ne pas ajouter -w

# Frontend
cd frontend
npm install && npm run build
# Servir dist/ avec nginx ou python -m http.server
```

### Variables d'environnement
| Variable | Défaut | Description |
|---|---|---|
| HARMONY_DATA_DIR | ./data | Répertoire SQLite |
| HARMONY_AUTH_ENABLED | true | `false` ouvre toute l'API sans connexion (déconseillé) |
| VITE_AUTH_ENABLED | true | À mettre à `false` avec la précédente (frontend, au build) |
| HARMONY_ADMIN_PASSWORD | (obligatoire) | Mot de passe du premier compte admin, 12 caractères minimum |
| HARMONY_SECRET_KEY | (obligatoire) | Clé de chiffrement des identifiants, 32 caractères minimum (`SECRET_KEY` avec Docker) |
| HARMONY_OLD_SECRET_KEY | — | Ancienne clé, le temps d'un démarrage, pour en changer |
| HARMONY_DEV | false | `true` en local : accepte clé et mot de passe par défaut, n'écoute que sur 127.0.0.1 |
| CORS_ORIGINS | * | Origines autorisées |
| FRONTEND_PORT | 3000 | Port exposé frontend |
| LOG_LEVEL | INFO | Niveau de log |
| TRUSTED_PROXY | — | Derrière un autre proxy (HTTPS) : son adresse IP, pour connaître celle des visiteurs (Docker) |
| VITE_API_BASE_URL | /api | URL base backend (frontend) |

## Hyperviseurs supportés
- Proxmox VE 7/8/9
- VMware vSphere / ESXi 7/8
- KVM / libvirt
- XCP-ng / XenServer
- Hyper-V (WinRM)
- Docker (API REST)
- AWS EC2

## Stack
- **Backend** : Python 3.11, Flask, paramiko, SQLite
- **Frontend** : React 18, TypeScript, Vite, Tailwind CSS, Recharts

## Fonctionnalités
- Dashboard multi-cluster en temps réel (WebSocket)
- Gestion VM/LXC : démarrage, arrêt, snapshots, backups, clonage
- Cloud-init éditeur (ciuser, sshkeys, ipconfig…)
- Ceph Manager (status, pools, OSDs, moniteurs)
- ZFS Manager (pools, détails)
- Capacity Planning avec tendance linéaire (semaine/mois)
- Webhooks d'événements VM (Slack, Discord, générique)
- Terminal SSH WebSocket
- Alertes avec webhooks
- Planificateur d'actions VM
- Pare-feu Proxmox
- Migrations inter-cluster
- Authentification 2FA TOTP
- Export Prometheus `/metrics` (avec une clé d'API en lecture seule)
