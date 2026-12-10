import { useState } from 'react'
import { Header } from '../components/layout/Header'
import { backendOrigin } from '../utils/backend'
import {
  BookOpen, Server, Database, Shield, Cpu, Globe2, Package,
  ChevronRight, Code2, Layers, Wrench, BarChart2, Users,
  Copy, CheckCircle, FileText, Zap, Terminal, Activity
} from 'lucide-react'

const CARD  = { backgroundColor: '#16162a', border: '1px solid #2a2a4a' }
const INPUT = { backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }

/* ─── Sections ─────────────────────────────────────────────────────────────── */
const SECTIONS = [
  { id: 'overview',    label: 'Vue d\'ensemble',       icon: BookOpen },
  { id: 'arch',        label: 'Architecture',           icon: Layers },
  { id: 'stack',       label: 'Stack technique',        icon: Code2 },
  { id: 'backend',     label: 'Backend',                icon: Server },
  { id: 'frontend',    label: 'Frontend',               icon: Globe2 },
  { id: 'database',    label: 'Base de données',        icon: Database },
  { id: 'security',    label: 'Auth & Sécurité',        icon: Shield },
  { id: 'features',    label: 'Fonctionnalités',        icon: Package },
  { id: 'api',         label: 'API Reference',          icon: Zap },
  { id: 'deploy',      label: 'Déploiement',            icon: Wrench },
]

/* ─── Helpers ───────────────────────────────────────────────────────────────── */
function H2({ children }: { children: React.ReactNode }) {
  return <h2 className="text-lg font-bold text-white mb-4 flex items-center gap-2">{children}</h2>
}
function H3({ children }: { children: React.ReactNode }) {
  return <h3 className="text-sm font-semibold text-harmony-300 mb-2 mt-5">{children}</h3>
}
function P({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-gray-400 leading-relaxed mb-3">{children}</p>
}

function CodeBlock({ code, lang = '' }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    navigator.clipboard.writeText(code)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <div className="relative rounded-xl overflow-hidden mb-4" style={{ backgroundColor: '#0a0a14', border: '1px solid #2a2a4a' }}>
      <div className="flex items-center justify-between px-4 py-2 border-b" style={{ borderColor: '#2a2a4a', backgroundColor: '#0d0d18' }}>
        <span className="text-[10px] text-gray-600 font-mono uppercase tracking-wider">{lang || 'code'}</span>
        <button onClick={copy} className="text-gray-600 hover:text-gray-300 transition-colors">
          {copied ? <CheckCircle size={13} className="text-emerald-400" /> : <Copy size={13} />}
        </button>
      </div>
      <pre className="px-4 py-3 text-xs text-gray-300 font-mono overflow-x-auto leading-relaxed whitespace-pre">{code.trim()}</pre>
    </div>
  )
}

function Table({ headers, rows }: { headers: string[]; rows: string[][] }) {
  return (
    <div className="rounded-xl overflow-hidden mb-4" style={CARD}>
      <table className="w-full text-sm">
        <thead>
          <tr style={{ backgroundColor: '#0f0f1a', borderBottom: '1px solid #2a2a4a' }}>
            {headers.map(h => <th key={h} className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wider">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} style={{ borderBottom: '1px solid rgba(42,42,74,0.5)' }} className="hover:bg-white/5 transition-colors">
              {row.map((cell, j) => (
                <td key={j} className="px-4 py-2.5 text-xs text-gray-300">
                  {cell.startsWith('`') ? <code className="text-harmony-300 bg-harmony-500/10 px-1.5 py-0.5 rounded font-mono">{cell.slice(1,-1)}</code> : cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Badge({ children, color = '#6366f1' }: { children: React.ReactNode; color?: string }) {
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full mr-1 mb-1"
      style={{ color, backgroundColor: `${color}20`, border: `1px solid ${color}30` }}>
      {children}
    </span>
  )
}

/* ─── Contenu par section ────────────────────────────────────────────────────── */
function SectionOverview() {
  return (
    <div>
      <H2><BookOpen size={18} className="text-harmony-400" /> Vue d'ensemble</H2>
      <P>Harmony est une plateforme web de gestion multi-cluster Proxmox VE conçue pour les équipes sysadmin. Elle centralise la supervision, l'automatisation et la documentation des infrastructures virtualisées.</P>
      <div className="grid grid-cols-2 gap-3 mb-5">
        {[
          { icon: Server,   label: '93 endpoints REST',       sub: 'Backend Flask' },
          { icon: Globe2,   label: '86 pages React',          sub: 'Frontend TypeScript' },
          { icon: Database, label: '27 tables SQLite',        sub: 'Base de données' },
          { icon: Package,  label: '50+ fonctionnalités',     sub: 'Sysadmin complètes' },
        ].map(({ icon: Icon, label, sub }) => (
          <div key={label} className="rounded-xl p-4 flex items-center gap-3" style={CARD}>
            <Icon size={20} className="text-harmony-400 flex-shrink-0" />
            <div>
              <p className="text-sm font-semibold text-white">{label}</p>
              <p className="text-xs text-gray-500">{sub}</p>
            </div>
          </div>
        ))}
      </div>
      <H3>Cas d'usage</H3>
      {[
        'Gérer N clusters Proxmox depuis une interface unique',
        'Surveiller la santé des VMs, nœuds et services en temps réel',
        'Documenter les procédures (runbooks) et plans de reprise (DR)',
        'Suivre les certificats SSL, patches, clés SSH avec alertes auto',
        'Générer des rapports clients PDF planifiés par email',
        'Portail client limité aux VMs qui leur sont assignées',
      ].map(u => (
        <div key={u} className="flex items-start gap-2 mb-1.5">
          <CheckCircle size={13} className="text-emerald-400 mt-0.5 flex-shrink-0" />
          <span className="text-sm text-gray-400">{u}</span>
        </div>
      ))}
    </div>
  )
}

function SectionArch() {
  return (
    <div>
      <H2><Layers size={18} className="text-harmony-400" /> Architecture</H2>
      <CodeBlock lang="architecture" code={`
┌─────────────────────────────────────────────┐
│              NAVIGATEUR                     │
│  React 18 + TypeScript + Vite + Tailwind    │
│  Zustand · React Router v6 · Axios          │
└──────────────┬──────────────────────────────┘
               │ HTTP REST /api/*
               │ WebSocket (terminal, métriques)
┌──────────────▼──────────────────────────────┐
│          BACKEND Flask 3                    │
│  93 Blueprints · Flask-CORS · Flask-Sock    │
│  JWT Bearer · TOTP 2FA · Fernet AES-256     │
└────────┬──────────────────────┬─────────────┘
         │ API Proxmox VE       │ SQLite
         │ HTTPS :8006          │ harmony.db
┌────────▼────────┐   ┌─────────▼──────────────┐
│  Clusters PVE   │   │  27 tables             │
│  (N clusters)   │   │  users/certs/runbooks  │
└─────────────────┘   └────────────────────────┘`} />
      <H3>Flux de données</H3>
      <ol className="space-y-2 text-sm text-gray-400">
        {[
          'Le frontend React envoie des requêtes axios vers /api/*',
          'Le backend Flask interroge l\'API Proxmox VE (:8006) ou SQLite',
          'Si aucun cluster connecté → données démo retournées automatiquement',
          'Métriques live et terminal SSH transitent par WebSocket (flask-sock)',
          'Les credentials sont chiffrés AES-256 (Fernet) avant stockage',
        ].map((s, i) => (
          <li key={i} className="flex items-start gap-2">
            <span className="text-harmony-400 font-mono text-xs mt-0.5 flex-shrink-0">{i+1}.</span>
            <span>{s}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

function SectionStack() {
  return (
    <div>
      <H2><Code2 size={18} className="text-harmony-400" /> Stack technique</H2>
      <H3>Frontend</H3>
      <Table
        headers={['Technologie', 'Version', 'Rôle']}
        rows={[
          ['React', '18.x', 'UI framework'],
          ['TypeScript', '5.x', 'Typage statique'],
          ['Vite', '5.x', 'Bundler / dev server'],
          ['Tailwind CSS', '3.x', 'Styles utilitaires'],
          ['React Router', '6.x', 'Routing SPA'],
          ['Zustand', '4.x', 'State management'],
          ['Axios', '1.x', 'Client HTTP'],
          ['Lucide React', 'latest', 'Icônes SVG'],
          ['React Flow', '11.x', 'Graphe topologie'],
          ['Recharts', '2.x', 'Graphiques métriques'],
        ]}
      />
      <H3>Backend</H3>
      <Table
        headers={['Technologie', 'Version', 'Rôle']}
        rows={[
          ['Python', '3.11+', 'Langage'],
          ['Flask', '3.x', 'Framework web'],
          ['Flask-CORS', '6.x', 'Cross-Origin headers'],
          ['Flask-Sock', '0.7', 'WebSocket SSH / métriques'],
          ['Paramiko', '3.x', 'Client SSH'],
          ['Cryptography', '46.x', 'Fernet AES-256 credentials'],
          ['PyOTP', '2.9', 'TOTP 2FA'],
          ['ReportLab', '4.x', 'Génération PDF'],
          ['SQLite3', 'stdlib', 'Base de données'],
          ['Requests', '2.x', 'Client HTTP Proxmox'],
        ]}
      />
    </div>
  )
}

function SectionBackend() {
  return (
    <div>
      <H2><Server size={18} className="text-harmony-400" /> Backend</H2>
      <H3>Démarrage</H3>
      <CodeBlock lang="bash" code={`cd backend
pip install -r requirements.txt
python -m flask --app harmony.app run --port 5000`} />
      <H3>Organisation des blueprints (93 fichiers)</H3>
      {[
        { cat: 'Infrastructure Proxmox', color: '#6366f1', items: ['clusters', 'nodes', 'metrics', 'actions', 'migration', 'crossmigration', 'live_migration', 'snapshots', 'backups', 'tasks', 'rrd'] },
        { cat: 'Stockage & Backup', color: '#f59e0b', items: ['storage', 'ceph', 'zfs', 'backup_history', 'backup_policies', 'backup_calendar', 'backup_verify', 'restore_wizard'] },
        { cat: 'Réseau & Sécurité', color: '#ef4444', items: ['firewall', 'networks', 'sdn_manager', 'wireguard', 'port_scanner', 'ipam', 'credentials', 'ssl_certs', 'ssh_key_inventory'] },
        { cat: 'Sysadmin Features', color: '#10b981', items: ['sla', 'patch_manager', 'config_drift', 'hw_health', 'runbooks_api', 'dr_plans', 'log_aggregation', 'systemd_services', 'process_monitor', 'package_inventory', 'unix_users', 'cron_manager', 'cmdb', 'change_log'] },
        { cat: 'Monitoring', color: '#0891b2', items: ['alerts', 'health_score', 'node_health', 'notifications', 'event_webhooks', 'timeline', 'capacity', 'logstream', 'ws_metrics'] },
        { cat: 'Business / Multi-tenant', color: '#8b5cf6', items: ['clients', 'portal', 'client_reports', 'reports', 'costs', 'audit'] },
      ].map(({ cat, color, items }) => (
        <div key={cat} className="mb-4">
          <p className="text-xs font-semibold mb-2" style={{ color }}>{cat}</p>
          <div className="flex flex-wrap gap-1">
            {items.map(i => <Badge key={i} color={color}>{i}.py</Badge>)}
          </div>
        </div>
      ))}
    </div>
  )
}

function SectionFrontend() {
  return (
    <div>
      <H2><Globe2 size={18} className="text-harmony-400" /> Frontend</H2>
      <H3>Démarrage</H3>
      <CodeBlock lang="bash" code={`cd frontend
npm install
npm run dev      # Dev → http://localhost:3000
npm run build    # Production → dist/`} />
      <H3>State management Zustand</H3>
      <CodeBlock lang="typescript" code={`// appStore.ts
{
  clusters: Cluster[]          // Clusters Proxmox connectés
  selectedCluster: string|null // Cluster actif
  vms: Record<string, Vm[]>   // Cache VMs par cluster
  toasts: Toast[]             // Notifications UI
  commandPaletteOpen: boolean  // ⌘K palette
}

// authStore.ts — persisté dans localStorage 'harmony-auth'
{
  user: { username: string, role: 'admin'|'operator'|'viewer' } | null
  token: string | null
}`} />
      <H3>Hooks personnalisés</H3>
      <Table
        headers={['Hook', 'Description']}
        rows={[
          ['`useSysadminAlerts`', 'Charge SSL/patches/SLA, cache 1 min, alimente badges sidebar'],
          ['`useAutoNotifications`', 'Surveille en arrière-plan, toasts automatiques toutes les 5 min'],
          ['`useClusters`', 'Charge et rafraîchit la liste des clusters Proxmox'],
          ['`useLiveMetrics`', 'WebSocket métriques CPU/RAM/réseau temps réel'],
          ['`usePlugins`', 'État activé/désactivé des plugins marketplace'],
        ]}
      />
      <H3>86 pages — répartition</H3>
      <div className="grid grid-cols-2 gap-3">
        {[
          { label: 'Infrastructure', count: 8,  color: '#6366f1' },
          { label: 'Stockage & Backup', count: 6, color: '#f59e0b' },
          { label: 'Réseau & Sécurité', count: 10, color: '#ef4444' },
          { label: 'Sysadmin Features', count: 20, color: '#10b981' },
          { label: 'Opérations', count: 12, color: '#0891b2' },
          { label: 'Monitoring', count: 8, color: '#f97316' },
          { label: 'Business', count: 6, color: '#8b5cf6' },
          { label: 'Paramètres & Auth', count: 16, color: '#6b7280' },
        ].map(({ label, count, color }) => (
          <div key={label} className="rounded-lg p-3 flex items-center justify-between" style={{ backgroundColor: '#0f0f1a', border: '1px solid #2a2a4a' }}>
            <span className="text-xs text-gray-400">{label}</span>
            <span className="text-sm font-bold" style={{ color }}>{count}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function SectionDatabase() {
  return (
    <div>
      <H2><Database size={18} className="text-harmony-400" /> Base de données</H2>
      <P>SQLite — fichier <code className="text-harmony-300 bg-harmony-500/10 px-1 rounded font-mono text-xs">backend/harmony.db</code> créé automatiquement au premier lancement. 27 tables.</P>
      <H3>Tables principales</H3>
      <Table
        headers={['Table', 'Contenu']}
        rows={[
          ['`clusters`', 'Clusters Proxmox (host, port, credentials chiffrés)'],
          ['`users`', 'Comptes admin (password bcrypt, totp_secret)'],
          ['`api_keys`', 'Clés API avec permissions RBAC'],
          ['`vm_notes`', 'Notes chronologiques par VM'],
          ['`ssl_certificates`', 'Suivi certifs SSL avec date expiration'],
          ['`ssh_keys`', 'Inventaire clés SSH (fingerprint + public_key)'],
          ['`runbooks`', 'Procédures markdown avec catégories et tags'],
          ['`dr_plans`', 'Plans DR avec RTO/RPO, étapes, tests'],
          ['`sla_events`', 'Événements d\'uptime/downtime par VM'],
          ['`patch_status`', 'État patches apt/kernel par nœud'],
          ['`config_snapshots`', 'Snapshots config VM pour détecter la dérive'],
          ['`clients`', 'Clients multi-tenant (multi-tenant)'],
          ['`client_vms`', 'Association clients ↔ VMs'],
          ['`scheduled_reports`', 'Rapports PDF planifiés par client'],
          ['`audit_log`', 'Journal d\'audit complet (qui/quoi/quand)'],
          ['`credentials_vault`', 'Coffre-fort chiffré (AES-256)'],
          ['`knowledge_base`', 'Wiki interne (articles markdown)'],
        ]}
      />
    </div>
  )
}

function SectionSecurity() {
  return (
    <div>
      <H2><Shield size={18} className="text-harmony-400" /> Auth & Sécurité</H2>
      <H3>Authentification admin</H3>
      <CodeBlock lang="http" code={`POST /api/auth/login
Content-Type: application/json

{ "username": "admin", "password": "admin" }

→ 200 { "token": "jwt-string", "user": { "username": "admin", "role": "admin" } }

// Toutes les requêtes suivantes :
Authorization: Bearer <token>`} />
      <H3>Niveaux d'accès RBAC</H3>
      <Table
        headers={['Rôle', 'Droits']}
        rows={[
          ['`admin`', 'Accès complet — gestion clusters, users, settings'],
          ['`operator`', 'Lecture + actions VM, pas de suppression de cluster'],
          ['`viewer`', 'Lecture seule sur toutes les ressources'],
        ]}
      />
      <H3>Chiffrement</H3>
      {[
        { label: 'Credentials Proxmox', tech: 'AES-256 via Fernet (cryptography)', icon: '🔐' },
        { label: 'Mots de passe users', tech: 'bcrypt via werkzeug.security', icon: '🔒' },
        { label: '2FA TOTP', tech: 'RFC 6238 via pyotp (Google Authenticator)', icon: '📱' },
        { label: 'Clés API', tech: 'SHA-256 hash stocké en base', icon: '🔑' },
        { label: 'Sessions', tech: 'JWT Bearer token (FLASK_SECRET_KEY)', icon: '🎫' },
      ].map(({ label, tech, icon }) => (
        <div key={label} className="flex items-start gap-3 mb-2 px-3 py-2 rounded-lg" style={{ backgroundColor: '#0f0f1a' }}>
          <span className="text-base">{icon}</span>
          <div>
            <span className="text-xs font-semibold text-white">{label}</span>
            <span className="text-xs text-gray-500"> — {tech}</span>
          </div>
        </div>
      ))}
    </div>
  )
}

function SectionFeatures() {
  const groups = [
    { icon: Server,    color: '#6366f1', label: 'Infrastructure', items: ['Multi-cluster Proxmox (N clusters)', 'VMs & LXC start/stop/clone/migrate', 'Console VNC + Terminal SSH WebSocket', 'Migration à chaud / inter-cluster', 'Topologie réseau interactive (React Flow)', 'Rolling update, Heatmap, Hyper-V/AWS'] },
    { icon: Database,  color: '#f59e0b', label: 'Stockage & Backup', items: ['Ceph, ZFS, stockages Proxmox', 'Politiques de backup + calendrier', 'Restore Wizard guidé (4 étapes)', 'Vérification intégrité (checksum + test restore)', 'Snapshots VM avec labels'] },
    { icon: Shield,    color: '#ef4444', label: 'Réseau & Sécurité', items: ['Firewall Proxmox + iptables/nftables VM', 'Port Scanner + détection suspects', 'WireGuard VPN, SDN/VLAN, IPAM', 'SSL certs avec alertes expiration', 'Clés SSH inventaire centralisé', 'Coffre-fort AES-256, 2FA TOTP, SSO OIDC'] },
    { icon: Wrench,    color: '#10b981', label: 'Sysadmin Features', items: ['SLA & Uptime (7/30/90j)', 'Patch Manager apt/kernel', 'Config Drift + comparateur snapshots', 'HW Health (temps + SMART disques)', 'Runbooks markdown + Plans DR', 'Services systemd, Processus live, Packages', 'Utilisateurs Unix, Crons, CMDB, Change Log'] },
    { icon: BarChart2, color: '#0891b2', label: 'Monitoring', items: ['Métriques live WebSocket (CPU/RAM/net)', 'Score de santé 0-100 par cluster/VM', 'Badges d\'alerte sidebar temps réel', 'Notifications push auto (toutes les 5 min)', 'Prometheus, Timeline, Webhooks sortants', 'Prévisions de capacité'] },
    { icon: Users,     color: '#8b5cf6', label: 'Business / Multi-tenant', items: ['CRUD clients + portail accès limité', 'Rapports PDF planifiés par email', 'Estimateur de coûts', 'Zammad ticketing, Base de connaissances', 'Journal d\'audit complet', 'Assistant IA (Claude API)'] },
    { icon: Activity,  color: '#f97316', label: 'UX & Productivité', items: ['Recherche globale ⌘K (6 sources)', 'Wizard d\'onboarding première connexion', 'Documentation API interactive', 'Export PDF sysadmin + CSV VMs', 'Notes par VM avec historique', 'Marketplace plugins (activation/désactivation)'] },
  ]
  return (
    <div>
      <H2><Package size={18} className="text-harmony-400" /> Fonctionnalités — 50+ features</H2>
      <div className="space-y-4">
        {groups.map(({ icon: Icon, color, label, items }) => (
          <div key={label} className="rounded-xl p-4" style={CARD}>
            <div className="flex items-center gap-2 mb-3">
              <Icon size={15} style={{ color }} />
              <span className="text-sm font-semibold text-white">{label}</span>
              <span className="text-xs text-gray-600 ml-auto">{items.length} features</span>
            </div>
            <div className="grid grid-cols-1 gap-1">
              {items.map(item => (
                <div key={item} className="flex items-center gap-2 text-xs text-gray-400">
                  <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: color }} />
                  {item}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function SectionApi() {
  return (
    <div>
      <H2><Zap size={18} className="text-harmony-400" /> API Reference</H2>
      <P>Toutes les routes nécessitent <code className="text-harmony-300 bg-harmony-500/10 px-1 rounded font-mono text-xs">Authorization: Bearer &lt;token&gt;</code> sauf <code className="text-harmony-300 bg-harmony-500/10 px-1 rounded font-mono text-xs">/api/auth/login</code>.</P>
      <H3>Authentification</H3>
      <CodeBlock lang="http" code={`POST /api/auth/login  { "username": "admin", "password": "admin" }
→ { "token": "...", "user": { "username": "admin", "role": "admin" } }`} />
      <H3>Clusters & VMs</H3>
      <CodeBlock lang="http" code={`GET  /api/clusters
GET  /api/clusters/<id>/vms
GET  /api/clusters/<id>/nodes
GET  /api/clusters/<id>/health       # { cluster_score, nodes, vms }
POST /api/clusters/<id>/vms/<vmid>/action  { "action": "start|stop|reboot" }`} />
      <H3>Sysadmin</H3>
      <CodeBlock lang="http" code={`GET  /api/ssl-certs
POST /api/ssl-certs
GET  /api/sla?cluster_id=&days=30
GET  /api/patch/<cluster_id>
GET  /api/runbooks
POST /api/runbooks/<id>/...
GET  /api/systemd/<cluster>/<node>
GET  /api/processes/<cluster>/<node>
GET  /api/packages/<cluster>/<node>
GET  /api/unix-users/<cluster>/<node>
GET  /api/crons/<cluster>
GET  /api/ports/<cluster>/<node>
GET  /api/cmdb
GET  /api/changes
GET  /api/sysadmin-report/pdf        # → application/pdf`} />
      <H3>WebSockets</H3>
      <CodeBlock lang="websocket" code={`${backendOrigin().replace(/^http/, 'ws')}/ws/metrics                                        # Métriques live
${backendOrigin().replace(/^http/, 'ws')}/api/terminal/ssh                                  # Terminal SSH
${backendOrigin().replace(/^http/, 'ws')}/api/clusters/<cluster>/vms/<type>/<vmid>/vncws    # Console VNC`} />
      <div className="rounded-xl p-4" style={{ backgroundColor: '#6366f110', border: '1px solid #6366f130' }}>
        <p className="text-xs text-harmony-300">💡 Documentation complète avec exemples interactifs disponible sur <strong>/api-docs</strong></p>
      </div>
    </div>
  )
}

function SectionDeploy() {
  return (
    <div>
      <H2><Wrench size={18} className="text-harmony-400" /> Déploiement</H2>
      <H3>Développement</H3>
      <CodeBlock lang="bash" code={`# Terminal 1 — Backend
cd backend && pip install -r requirements.txt
python -m flask --app harmony.app run --port 5000 --debug

# Terminal 2 — Frontend
cd frontend && npm install && npm run dev
# → http://localhost:3000`} />
      <H3>Variables d'environnement backend</H3>
      <CodeBlock lang="bash" code={`FLASK_SECRET_KEY=<clé-secrète-forte>   # Signature JWT
HARMONY_DB_PATH=/data/harmony.db         # Chemin SQLite
HARMONY_ENCRYPT_KEY=<fernet-key>        # Chiffrement credentials

# Générer les clés :
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
python -c "import secrets; print(secrets.token_hex(32))"`} />
      <H3>Production (Gunicorn + Nginx)</H3>
      <CodeBlock lang="bash" code={`# Build frontend
cd frontend && npm run build   # → dist/

# Backend Gunicorn
pip install gunicorn
gunicorn -w 4 --bind 0.0.0.0:5000 "harmony.app:app"`} />
      <CodeBlock lang="nginx" code={`server {
  listen 443 ssl;
  server_name harmony.example.com;

  # Frontend (statique)
  location / {
    root /var/www/harmony/dist;
    try_files $uri $uri/ /index.html;
  }

  # Backend API
  location /api/ {
    proxy_pass http://127.0.0.1:5000;
  }

  # WebSockets SSH/métriques
  location /api/terminal/ {
    proxy_pass http://127.0.0.1:5000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
  }
}`} />
      <H3>Mode démo (sans Proxmox)</H3>
      <P>Harmony fonctionne sans cluster connecté — chaque endpoint retourne des données démo réalistes. Credentials démo : <code className="text-harmony-300 font-mono text-xs">admin / admin</code></P>
    </div>
  )
}

const CONTENT_MAP: Record<string, React.ReactNode> = {
  overview:  <SectionOverview />,
  arch:      <SectionArch />,
  stack:     <SectionStack />,
  backend:   <SectionBackend />,
  frontend:  <SectionFrontend />,
  database:  <SectionDatabase />,
  security:  <SectionSecurity />,
  features:  <SectionFeatures />,
  api:       <SectionApi />,
  deploy:    <SectionDeploy />,
}

/* ─── Page principale ────────────────────────────────────────────────────────── */
export default function TechDocs() {
  const [active, setActive] = useState('overview')

  return (
    <div className="flex flex-col h-full">
      <Header title="Documentation Technique" loading={false} onRefresh={() => {}} />
      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar navigation */}
        <aside className="w-52 flex-shrink-0 flex flex-col border-r py-4 px-2 space-y-0.5"
          style={{ backgroundColor: '#0d0d18', borderColor: '#2a2a4a' }}>
          <div className="px-2 mb-3">
            <div className="flex items-center gap-2 mb-1">
              <FileText size={14} className="text-harmony-400" />
              <span className="text-xs font-semibold text-white">Harmony</span>
            </div>
            <p className="text-[10px] text-gray-600">v1.0.0 — Documentation technique</p>
          </div>
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <button key={id} onClick={() => setActive(id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs transition-colors text-left ${
                active === id ? 'bg-harmony-500/20 text-harmony-300' : 'text-gray-500 hover:text-gray-300 hover:bg-white/5'
              }`}>
              <Icon size={13} className="flex-shrink-0" />
              <span className="flex-1">{label}</span>
              {active === id && <ChevronRight size={11} className="text-harmony-400" />}
            </button>
          ))}
          <div className="mt-auto pt-4 px-2 border-t" style={{ borderColor: '#2a2a4a' }}>
            <a href="/api-docs" className="flex items-center gap-2 text-xs text-harmony-400 hover:text-harmony-300 transition-colors">
              <Terminal size={12} /> API interactive →
            </a>
          </div>
        </aside>

        {/* Content */}
        <main className="flex-1 overflow-auto p-8">
          <div className="max-w-3xl">
            {CONTENT_MAP[active]}
          </div>
        </main>
      </div>
    </div>
  )
}
