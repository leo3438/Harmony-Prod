-- Schéma de la base Harmony (SQLite).
-- Une base vide le reçoit au premier démarrage. Pour le changer, voir MIGRATIONS dans store.py.

CREATE TABLE clusters (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    host        TEXT NOT NULL,
    port        INTEGER DEFAULT 8006,
    auth_type   TEXT NOT NULL,                               -- 'token' | 'password'
    credentials TEXT NOT NULL,                               -- JSON chiffré Fernet
    verify_ssl  INTEGER DEFAULT 0,
    created_at  TEXT DEFAULT (datetime('now')),
    type        TEXT DEFAULT 'proxmox'
);

CREATE TABLE alert_rules (
    id           TEXT PRIMARY KEY,
    name         TEXT NOT NULL,
    cluster_id   TEXT NOT NULL,
    node         TEXT,                                       -- NULL = tous les noeuds
    metric       TEXT NOT NULL,                              -- cpu | mem | disk | swap
    threshold    REAL NOT NULL,                              -- pourcentage 0-100
    severity     TEXT NOT NULL DEFAULT 'warning',            -- warning | critical
    webhook_url  TEXT,
    webhook_type TEXT DEFAULT 'generic',                     -- generic | slack | discord
    enabled      INTEGER DEFAULT 1,
    created_at   TEXT DEFAULT (datetime('now')),
    duration_minutes INTEGER NOT NULL DEFAULT 0,             -- seuil dépassé depuis au moins ce temps
    channel_ids  TEXT NOT NULL DEFAULT '[]'                  -- JSON : canaux de notification prévenus
);

CREATE TABLE alert_events (
    id          TEXT PRIMARY KEY,
    rule_id     TEXT NOT NULL,
    rule_name   TEXT NOT NULL,
    cluster_id  TEXT NOT NULL,
    node        TEXT NOT NULL,
    metric      TEXT NOT NULL,
    value       REAL NOT NULL,
    threshold   REAL NOT NULL,
    severity    TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'active',              -- active | resolved
    fired_at    TEXT NOT NULL DEFAULT (datetime('now')),
    resolved_at TEXT
);

CREATE TABLE schedules (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    cluster_id  TEXT NOT NULL,
    vmid        INTEGER NOT NULL,
    node        TEXT NOT NULL,
    vm_type     TEXT NOT NULL,
    action      TEXT NOT NULL,
    snap_name   TEXT,
    hour        INTEGER NOT NULL,
    minute      INTEGER NOT NULL DEFAULT 0,
    days        TEXT NOT NULL DEFAULT '0,
    1,
    2,
    3,
    4,
    5,
    6',
    enabled     INTEGER DEFAULT 1,
    last_run    TEXT,
    created_at  TEXT DEFAULT (datetime('now')),
    storage     TEXT,
    last_error  TEXT,
    last_status TEXT,
    keep_last   INTEGER
);

CREATE TABLE audit_log (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    ts           TEXT DEFAULT (datetime('now')),
    method       TEXT NOT NULL,
    path         TEXT NOT NULL,
    status       INTEGER,
    duration_ms  INTEGER,
    ip           TEXT,
    user_agent   TEXT,
    body_summary TEXT,
    username     TEXT DEFAULT ''
);

CREATE TABLE harmony_users (
    id            TEXT PRIMARY KEY,
    username      TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'admin',
    totp_secret   TEXT DEFAULT NULL,
    created_at    TEXT DEFAULT (datetime('now')),
    email         TEXT DEFAULT '',
    display_name  TEXT DEFAULT '',
    client_id     TEXT DEFAULT NULL
);

CREATE TABLE harmony_sessions (
    token      TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL
);

CREATE TABLE event_webhooks (
    id           TEXT PRIMARY KEY,
    name         TEXT NOT NULL,
    url          TEXT NOT NULL,
    events       TEXT NOT NULL,
    webhook_type TEXT DEFAULT 'generic',
    enabled      INTEGER DEFAULT 1,
    created_at   TEXT NOT NULL
);

CREATE TABLE ansible_playbooks (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    content    TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE ansible_jobs (
    id          TEXT PRIMARY KEY,
    playbook_id TEXT,
    hosts       TEXT,
    status      TEXT DEFAULT 'running',
    output      TEXT DEFAULT '',
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);

CREATE TABLE notification_channels (
    id         TEXT PRIMARY KEY,
    type       TEXT NOT NULL,
    config     TEXT NOT NULL DEFAULT '{}',
    enabled    INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE k8s_clusters (
    id         TEXT PRIMARY KEY,
    cluster_id TEXT NOT NULL,
    name       TEXT NOT NULL,
    api_url    TEXT NOT NULL,
    token      TEXT DEFAULT '',
    kubeconfig TEXT DEFAULT '',
    vm_ids     TEXT DEFAULT '[]',
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE ipam_reservations (
    id         TEXT PRIMARY KEY,
    ip         TEXT NOT NULL,
    label      TEXT DEFAULT '',
    vm_id      TEXT DEFAULT '',
    cluster_id TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE cost_config (
    id                TEXT PRIMARY KEY DEFAULT 'default',
    cpu_per_hour      REAL DEFAULT 0.005,
    ram_gb_per_hour   REAL DEFAULT 0.002,
    disk_gb_per_month REAL DEFAULT 0.05,
    electricity_kwh   REAL DEFAULT 0.15,
    power_per_node_w  REAL DEFAULT 150,
    updated_at        TEXT DEFAULT (datetime('now'))
);

CREATE TABLE access_keys (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    role        TEXT NOT NULL,
    secret_hash TEXT UNIQUE NOT NULL,
    user_id     TEXT NOT NULL,                               -- qui l'a créée
    created_at  TEXT NOT NULL,
    expires_at  TEXT,                                        -- NULL = jamais
    last_used   TEXT
);

CREATE TABLE trusted_certificates (
    host        TEXT NOT NULL,
    port        INTEGER NOT NULL,
    fingerprint TEXT NOT NULL,
    since       TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (host, port)
);

CREATE TABLE postinstall_scripts (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    content    TEXT NOT NULL,
    type       TEXT DEFAULT 'shell',
    created_at TEXT
);

CREATE TABLE postinstall_jobs (
    id          TEXT PRIMARY KEY,
    cluster_id  TEXT,
    vmid        INTEGER,
    node        TEXT,
    script_id   TEXT,
    script_name TEXT,
    method      TEXT,
    status      TEXT DEFAULT 'pending',
    output      TEXT DEFAULT '',
    error       TEXT DEFAULT '',
    started_at  TEXT,
    finished_at TEXT
);

CREATE TABLE vm_discoveries (
    id            TEXT PRIMARY KEY,
    cluster_id    TEXT,
    vmid          INTEGER,
    node          TEXT,
    ssh_host      TEXT,
    discovered_at TEXT,
    os_info       TEXT,
    services_json TEXT,
    ports_json    TEXT,
    packages_json TEXT,
    disk_info     TEXT,
    memory_info   TEXT
);

CREATE TABLE pfsense_connections (
    vm_key         TEXT PRIMARY KEY,
    host           TEXT,
    user           TEXT,
    password       TEXT,
    port           INTEGER DEFAULT 443,
    last_connected TEXT
);

CREATE TABLE credentials (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    type        TEXT NOT NULL,
    host        TEXT DEFAULT '',
    port        INTEGER DEFAULT 22,
    username    TEXT DEFAULT '',
    secret      TEXT NOT NULL,
    description TEXT DEFAULT '',
    tags        TEXT DEFAULT '',
    created_at  TEXT,
    last_used   TEXT
);

CREATE TABLE maintenance_sessions (
    id            TEXT PRIMARY KEY,
    cluster_id    TEXT NOT NULL,
    node          TEXT NOT NULL,
    status        TEXT DEFAULT 'planned',
    target_nodes  TEXT DEFAULT '[]',
    vm_migrations TEXT DEFAULT '[]',
    reason        TEXT DEFAULT '',
    started_at    TEXT,
    ended_at      TEXT,
    created_at    TEXT
);

CREATE TABLE wireguard_servers (
    id           TEXT PRIMARY KEY,
    cluster_id   TEXT,
    node         TEXT,
    ssh_host     TEXT,
    ssh_user     TEXT,
    ssh_password TEXT,
    public_key   TEXT,
    private_key  TEXT,
    port         INTEGER DEFAULT 51820,
    subnet       TEXT DEFAULT '10.8.0.0/24',
    dns          TEXT DEFAULT '1.1.1.1',
    status       TEXT DEFAULT 'unknown',
    created_at   TEXT
);

CREATE TABLE wireguard_peers (
    id            TEXT PRIMARY KEY,
    server_id     TEXT NOT NULL,
    name          TEXT,
    public_key    TEXT,
    private_key   TEXT,
    allowed_ips   TEXT,
    preshared_key TEXT,
    created_at    TEXT
);

CREATE TABLE zammad_config (
    id               INTEGER PRIMARY KEY DEFAULT 1,
    url              TEXT DEFAULT '',
    token            TEXT DEFAULT '',
    group_name       TEXT DEFAULT 'Users',
    customer_email   TEXT DEFAULT 'harmony@local',
    enabled          INTEGER DEFAULT 0,
    auto_alert       INTEGER DEFAULT 1,
    auto_maintenance INTEGER DEFAULT 1
);

CREATE TABLE cross_migrations (
    id              TEXT PRIMARY KEY,
    status          TEXT DEFAULT 'pending',
    source_cluster  TEXT NOT NULL,
    source_vmid     TEXT NOT NULL,
    source_node     TEXT NOT NULL,
    source_type     TEXT NOT NULL,
    target_cluster  TEXT NOT NULL,
    target_vmid     INTEGER NOT NULL,
    target_node     TEXT NOT NULL,
    target_storage  TEXT NOT NULL,
    strategy        TEXT NOT NULL,
    network_mapping TEXT DEFAULT '{}',
    options         TEXT DEFAULT '{}',
    steps           TEXT DEFAULT '[]',
    error           TEXT,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);

CREATE TABLE plugin_registry (
    id            TEXT PRIMARY KEY,
    enabled       INTEGER DEFAULT 0,
    settings_json TEXT DEFAULT '{}',
    installed_at  TEXT,
    updated_at    TEXT
);

CREATE TABLE kb_articles (
    id         TEXT PRIMARY KEY,
    ticket_id  TEXT,
    title      TEXT NOT NULL,
    problem    TEXT DEFAULT '',
    solution   TEXT DEFAULT '',
    tags       TEXT DEFAULT '',
    source     TEXT DEFAULT 'zammad',
    views      INTEGER DEFAULT 0,
    helpful    INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT
);

CREATE TABLE kb_embeddings (
    id            TEXT PRIMARY KEY,
    content       TEXT NOT NULL,
    embedding     BLOB,
    source        TEXT DEFAULT 'ticket',
    metadata_json TEXT DEFAULT '{}'
);

CREATE TABLE kb_config (
    id                INTEGER PRIMARY KEY DEFAULT 1,
    llm_provider      TEXT DEFAULT 'none',
    claude_api_key    TEXT DEFAULT '',
    ollama_url        TEXT DEFAULT 'http://localhost:11434',
    ollama_model      TEXT DEFAULT 'llama3',
    embedding_backend TEXT DEFAULT 'auto',
    last_sync_at      TEXT,
    tickets_indexed   INTEGER DEFAULT 0
);

CREATE TABLE change_freeze (
    id         TEXT PRIMARY KEY,
    title      TEXT NOT NULL,
    start_dt   TEXT NOT NULL,
    end_dt     TEXT NOT NULL,
    reason     TEXT DEFAULT '',
    severity   TEXT DEFAULT 'soft',
    created_by TEXT DEFAULT 'admin',
    created_at TEXT
);

CREATE TABLE oidc_config (
    id             INTEGER PRIMARY KEY DEFAULT 1,
    enabled        INTEGER DEFAULT 0,
    provider_name  TEXT DEFAULT 'custom',
    client_id      TEXT DEFAULT '',
    client_secret  TEXT DEFAULT '',
    discovery_url  TEXT DEFAULT '',
    redirect_uri   TEXT DEFAULT '',
    button_label   TEXT DEFAULT 'Se connecter avec SSO',
    allowed_emails TEXT NOT NULL DEFAULT ''
);

CREATE TABLE sso_identities (
    issuer  TEXT NOT NULL,
    subject TEXT NOT NULL,
    user_id TEXT NOT NULL,
    PRIMARY KEY (issuer, subject)
);

CREATE TABLE client_report_configs (
    id            TEXT PRIMARY KEY,
    client_id     TEXT NOT NULL,
    name          TEXT NOT NULL,
    frequency     TEXT NOT NULL DEFAULT 'monthly',
    send_email    INTEGER DEFAULT 0,
    email         TEXT DEFAULT '',
    include_vms   INTEGER DEFAULT 1,
    include_costs INTEGER DEFAULT 1,
    enabled       INTEGER DEFAULT 1,
    last_run      TEXT,
    created_at    TEXT DEFAULT (datetime('now'))
);

CREATE TABLE client_report_history (
    id           TEXT PRIMARY KEY,
    config_id    TEXT NOT NULL,
    client_id    TEXT NOT NULL,
    client_name  TEXT NOT NULL,
    generated_at TEXT NOT NULL,
    format       TEXT DEFAULT 'html',
    content      TEXT NOT NULL,
    sent_email   INTEGER DEFAULT 0
);

CREATE TABLE smtp_config (
    id        INTEGER PRIMARY KEY DEFAULT 1,
    host      TEXT DEFAULT '',
    port      INTEGER DEFAULT 587,
    username  TEXT DEFAULT '',
    password  TEXT DEFAULT '',
    use_tls   INTEGER DEFAULT 1,
    from_addr TEXT DEFAULT ''
);

CREATE TABLE clients (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    company    TEXT DEFAULT '',
    email      TEXT DEFAULT '',
    phone      TEXT DEFAULT '',
    address    TEXT DEFAULT '',
    notes      TEXT DEFAULT '',
    color      TEXT DEFAULT '#6366f1',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE client_resources (
    id         TEXT PRIMARY KEY,
    client_id  TEXT NOT NULL,
    cluster_id TEXT NOT NULL,
    node       TEXT NOT NULL,
    vmid       INTEGER NOT NULL,
    vmtype     TEXT DEFAULT 'qemu',
    vm_name    TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE vm_notes (
    id         TEXT PRIMARY KEY,
    cluster_id TEXT NOT NULL,
    vmid       INTEGER NOT NULL,
    author     TEXT NOT NULL,
    body       TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
);

-- période pendant laquelle une VM est restée en marche, ou arrêtée

CREATE TABLE availability (
    id         INTEGER PRIMARY KEY,
    cluster_id TEXT NOT NULL,
    vmid       INTEGER NOT NULL,
    vm_name    TEXT NOT NULL,
    up         INTEGER NOT NULL,
    started    REAL NOT NULL,                                -- secondes depuis 1970
    ended      REAL NOT NULL
);

CREATE INDEX availability_vm ON availability (cluster_id, vmid, id);

CREATE TABLE ssl_certificates (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    domain     TEXT NOT NULL,
    cluster_id TEXT DEFAULT '',
    vmid       INTEGER DEFAULT 0,
    vm_name    TEXT DEFAULT '',
    issuer     TEXT DEFAULT '',
    expires_at TEXT NOT NULL,
    auto_renew INTEGER DEFAULT 0,
    notes      TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE config_snapshots (
    id         TEXT PRIMARY KEY,
    cluster_id TEXT NOT NULL,
    vmid       INTEGER NOT NULL,
    vm_name    TEXT DEFAULT '',
    config     TEXT NOT NULL,
    label      TEXT DEFAULT 'auto',
    snapped_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE ssh_keys (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    fingerprint TEXT DEFAULT '',
    public_key  TEXT NOT NULL,
    cluster_id  TEXT DEFAULT '',
    vmid        INTEGER DEFAULT 0,
    vm_name     TEXT DEFAULT '',
    username    TEXT DEFAULT 'root',
    notes       TEXT DEFAULT '',
    created_at  TEXT DEFAULT (datetime('now'))
);

CREATE TABLE runbooks (
    id          TEXT PRIMARY KEY,
    title       TEXT NOT NULL,
    description TEXT DEFAULT '',
    category    TEXT DEFAULT 'general',
    content     TEXT DEFAULT '',
    tags        TEXT DEFAULT '',
    created_at  TEXT DEFAULT (datetime('now')),
    updated_at  TEXT DEFAULT (datetime('now'))
);

CREATE TABLE dr_plans (
    id           TEXT PRIMARY KEY,
    name         TEXT NOT NULL,
    description  TEXT DEFAULT '',
    steps        TEXT NOT NULL DEFAULT '',
    rto_minutes  INTEGER DEFAULT 60,
    rpo_minutes  INTEGER DEFAULT 240,
    last_tested  TEXT DEFAULT NULL,
    created_at   TEXT DEFAULT (datetime('now')),
    vm_names     TEXT NOT NULL DEFAULT '',
    responsible  TEXT NOT NULL DEFAULT '',
    priority     TEXT NOT NULL DEFAULT 'medium',
    test_result  TEXT,
    test_details TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE alert_rules_cfg (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    metric     TEXT NOT NULL,                                -- cpu | memory | disk
    operator   TEXT NOT NULL,                                -- gt | lt
    threshold  REAL NOT NULL,
    scope      TEXT NOT NULL,                                -- vm | node | cluster
    target     TEXT DEFAULT '',                              -- vmid ou node ou ''
    cluster_id TEXT DEFAULT '',
    enabled    INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE backup_verifications (
    cluster_id  TEXT NOT NULL,
    volid       TEXT NOT NULL,
    status      TEXT NOT NULL,                               -- ok | corrupt | failed
    message     TEXT DEFAULT '',
    size_bytes  INTEGER NOT NULL,
    verified_at TEXT NOT NULL,
    duration_s  INTEGER NOT NULL,
    PRIMARY KEY (cluster_id, volid)
);

CREATE TABLE cmdb_entries (
    id           TEXT PRIMARY KEY,
    updated_at   TEXT NOT NULL,
    vmid         INTEGER NOT NULL DEFAULT 0,
    vm_name      TEXT NOT NULL DEFAULT '',
    cluster_id   TEXT NOT NULL DEFAULT '',
    os           TEXT NOT NULL DEFAULT '',
    kernel       TEXT NOT NULL DEFAULT '',
    ip           TEXT NOT NULL DEFAULT '',
    fqdn         TEXT NOT NULL DEFAULT '',
    owner        TEXT NOT NULL DEFAULT '',
    env          TEXT NOT NULL DEFAULT '',
    criticality  TEXT NOT NULL DEFAULT '',
    sla_target   TEXT NOT NULL DEFAULT '',
    contacts     TEXT NOT NULL DEFAULT '',
    dependencies TEXT NOT NULL DEFAULT '',
    description  TEXT NOT NULL DEFAULT '',
    tags         TEXT NOT NULL DEFAULT '',
    notes        TEXT NOT NULL DEFAULT ''
);

CREATE TABLE change_log (
    id          TEXT PRIMARY KEY,
    ts          TEXT NOT NULL,
    title       TEXT NOT NULL DEFAULT '',
    category    TEXT NOT NULL DEFAULT '',
    severity    TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL DEFAULT '',
    author      TEXT NOT NULL DEFAULT '',
    vm_name     TEXT NOT NULL DEFAULT '',
    cluster_id  TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    ticket      TEXT NOT NULL DEFAULT ''
);
