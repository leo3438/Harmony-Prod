/**
 * Every page of Harmony, for the menu and the search (⌘K).
 * The menu shows only the main ones; the search finds them all.
 * `plugin`: shown only when that plugin is enabled. `words`: other words that find the page.
 */
export interface PageInfo {
  path: string
  label: string
  plugin?: string
  words?: string
}

/** Main menu, as in the mockup */
export const MAIN_PAGES: PageInfo[] = [
  { path: '/', label: "Vue d'ensemble", words: 'accueil dashboard tableau de bord' },
  { path: '/vms', label: 'Machines', words: 'vm lxc conteneurs' },
  { path: '/nodes', label: 'Nœuds', words: 'noeuds serveurs hôtes' },
  { path: '/backup-history', label: 'Sauvegardes', words: 'backup historique' },
  { path: '/alerts', label: 'Alertes', words: 'incidents' },
]

/** Lien du menu vers toutes les autres pages */
export const ALL_PAGES_PAGE: PageInfo = { path: '/pages', label: 'Toutes les pages', words: 'plan du site menu outils' }

export const SETTINGS_PAGE: PageInfo = { path: '/settings', label: 'Réglages', words: 'paramètres clusters smtp' }

/** Pages hors du menu, rangées par thème (page « Toutes les pages ») */
export const PAGE_GROUPS: { title: string; pages: PageInfo[] }[] = [
  { title: 'Machines et clusters', pages: [
    { path: '/pools', label: 'Pools de ressources', words: 'regroupement machines stockages' },
    { path: '/create-vm', label: 'Créer une machine', words: 'nouvelle vm assistant' },
    { path: '/add-cluster', label: 'Ajouter un cluster', words: 'hyperviseur proxmox vmware hyper-v docker' },
    { path: '/hypervisor-overview', label: 'Tous les hyperviseurs', words: 'multi-hyperviseur' },
    { path: '/topology', label: 'Topologie', words: 'carte graphe réseau' },
    { path: '/tasks', label: 'Tâches Proxmox', words: 'logs journal tâches' },
    { path: '/migration', label: 'Migration entre clusters', words: 'déplacer' },
    { path: '/live-migration', label: 'Migration à chaud', plugin: 'plugin-live-migration', words: 'live' },
    { path: '/cross-migration', label: 'Migration entre hyperviseurs', plugin: 'plugin-cross-migration', words: 'vmware hyper-v import' },
    { path: '/capacity', label: 'Capacité', plugin: 'plugin-capacity', words: 'prévision' },
    { path: '/kubernetes', label: 'Kubernetes', plugin: 'plugin-kubernetes', words: 'k8s k3s' },
    { path: '/gpu', label: 'Cartes graphiques', plugin: 'plugin-gpu', words: 'gpu passthrough pci' },
    { path: '/vnc', label: 'Console VNC', plugin: 'plugin-vnc', words: 'écran' },
    { path: '/terminal', label: 'Terminal', words: 'ssh shell' },
    { path: '/multi-terminal', label: 'Plusieurs terminaux', plugin: 'plugin-multi-terminal', words: 'multi ssh' },
  ] },
  { title: 'Sauvegardes et stockage', pages: [
    { path: '/backup-calendar', label: 'Calendrier des sauvegardes', words: 'backup planning' },
    { path: '/backup-verify', label: 'Vérifier les sauvegardes', words: 'backup contrôle' },
    { path: '/restore-wizard', label: 'Restaurer une sauvegarde', words: 'restore' },
    { path: '/timeline', label: "Chronologie des événements", words: 'timeline historique' },
    { path: '/storage', label: 'Stockage', words: 'disques datastores' },
    { path: '/ceph', label: 'Ceph', plugin: 'plugin-ceph' },
    { path: '/zfs', label: 'ZFS', plugin: 'plugin-zfs', words: 'pool' },
    { path: '/dr-plans', label: 'Plans de reprise', words: 'dr rpo rto' },
  ] },
  { title: 'Réseau et sécurité', pages: [
    { path: '/firewall', label: 'Pare-feu', words: 'firewall règles' },
    { path: '/network', label: 'Interfaces réseau des nœuds', words: 'ponts bridge vmbr bond vlan' },
    { path: '/sdn', label: 'Réseau et VLAN', plugin: 'plugin-sdn', words: 'sdn zones' },
    { path: '/ipam', label: 'Adresses IP', plugin: 'plugin-ipam', words: 'ipam sous-réseaux' },
    { path: '/wireguard', label: 'WireGuard', plugin: 'plugin-wireguard', words: 'vpn' },
    { path: '/port-scanner', label: 'Ports ouverts', words: 'scanner nmap' },
    { path: '/ssl-certs', label: 'Certificats SSL', words: 'tls https expiration' },
    { path: '/ssh-keys', label: 'Clés SSH', words: 'authorized_keys' },
    { path: '/unix-users', label: 'Comptes Unix des nœuds', words: 'utilisateurs linux' },
    { path: '/users', label: 'Comptes Proxmox', words: 'utilisateurs pve' },
    { path: '/accounts', label: 'Comptes Harmony', words: 'utilisateurs accès rôles' },
    { path: '/api-keys', label: 'Clés API', words: 'jetons token' },
    { path: '/credentials', label: 'Coffre des identifiants', words: 'mots de passe vault' },
    { path: '/account', label: 'Mon compte', words: 'profil e-mail mot de passe 2fa totp double authentification' },
    { path: '/oidc-settings', label: 'Connexion par SSO', words: 'oidc keycloak google' },
    { path: '/audit', label: "Journal d'audit", words: 'historique actions' },
    { path: '/change-freeze', label: 'Gel des changements', words: 'freeze' },
  ] },
  { title: 'Exploitation', pages: [
    { path: '/scheduler', label: 'Planificateur', words: 'tâches planifiées snapshots' },
    { path: '/maintenance', label: 'Maintenance des nœuds', words: 'vider nœud' },
    { path: '/rolling-update', label: 'Mise à jour nœud par nœud', plugin: 'plugin-rolling-update', words: 'rolling' },
    { path: '/patch-manager', label: 'Mises à jour des nœuds', words: 'paquets apt patch' },
    { path: '/packages', label: 'Paquets installés', words: 'inventaire apt' },
    { path: '/systemd-services', label: 'Services systemd', words: 'daemon' },
    { path: '/process-monitor', label: 'Processus', words: 'top cpu' },
    { path: '/cron-manager', label: 'Tâches cron', words: 'crontab' },
    { path: '/node-health', label: 'Santé des nœuds', words: 'état' },
    { path: '/hw-health', label: 'Santé du matériel', words: 'smart température disques' },
    { path: '/config-drift', label: 'Écarts de configuration', words: 'drift' },
  ] },
  { title: 'Alertes et suivi', pages: [
    { path: '/alert-rules', label: "Règles d'alerte", words: 'seuils' },
    { path: '/notifications', label: 'Notifications', words: 'email slack discord' },
    { path: '/event-webhooks', label: 'Webhooks', plugin: 'plugin-webhooks', words: 'événements' },
    { path: '/sla', label: 'Disponibilité', words: 'sla uptime' },
    { path: '/log-aggregation', label: 'Journaux des machines', words: 'logs syslog' },
    { path: '/logs', label: 'Journal en direct', words: 'logs live' },
    { path: '/runbooks', label: 'Procédures', words: 'runbooks' },
    { path: '/change-log', label: 'Journal des changements', words: 'change log' },
    { path: '/cmdb', label: 'Fiches des équipements', words: 'cmdb inventaire' },
  ] },
  { title: 'Automatisation et intégrations', pages: [
    { path: '/inventory', label: 'Inventaire des services', plugin: 'plugin-inventory' },
    { path: '/ansible', label: 'Ansible', plugin: 'plugin-ansible', words: 'playbook' },
    { path: '/postinstall', label: 'Scripts post-installation', plugin: 'plugin-postinstall', words: 'cloud-init' },
    { path: '/terraform', label: 'Export Terraform', plugin: 'plugin-terraform', words: 'hcl' },
    { path: '/vm-yaml', label: 'Machines en YAML', plugin: 'plugin-vm-yaml', words: 'import export' },
    { path: '/kb', label: 'Base de connaissances', plugin: 'plugin-knowledge-base', words: 'documentation' },
    { path: '/zammad', label: 'Zammad', plugin: 'plugin-zammad', words: 'tickets' },
    { path: '/prometheus', label: 'Prometheus', plugin: 'plugin-prometheus', words: 'métriques grafana' },
    { path: '/reports', label: 'Rapports', plugin: 'plugin-reports', words: 'pdf' },
    { path: '/assistant', label: 'Assistant', words: 'ia questions' },
  ] },
  { title: 'Clients et documentation', pages: [
    { path: '/clients', label: 'Clients', words: 'portail' },
    { path: '/costs', label: 'Coûts', words: 'prix facturation' },
    { path: '/marketplace', label: 'Plugins', words: 'extensions modules' },
    { path: '/api-docs', label: "Documentation de l'API", words: 'rest' },
    { path: '/tech-docs', label: 'Documentation technique', words: 'aide' },
  ] },
]

export const OTHER_PAGES: PageInfo[] = PAGE_GROUPS.flatMap(g => g.pages)

export const ALL_PAGES: PageInfo[] = [...MAIN_PAGES, ALL_PAGES_PAGE, SETTINGS_PAGE, ...OTHER_PAGES]

/** Lowercase, without accents: « Nœuds » and « noeuds » match */
export const norm = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/œ/g, 'oe').toLowerCase()
