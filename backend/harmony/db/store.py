# -*- coding: utf-8 -*-
"""
Harmony — stockage persistant des configurations de clusters.

SQLite simple avec chiffrement Fernet des credentials.
Emplacement : $HARMONY_DATA_DIR/harmony.db  (défaut : ./data/harmony.db)
"""

import os
import hashlib
import json
import sqlite3
import logging
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Dict, Optional

from harmony import crypto

logger = logging.getLogger('harmony.db')

_lock = threading.Lock()
_db_path: Optional[str] = None


def _conn() -> sqlite3.Connection:
    c = sqlite3.connect(_db_path, check_same_thread=False)
    c.row_factory = sqlite3.Row
    return c


CMDB_FIELDS = ('vm_name', 'cluster_id', 'os', 'kernel', 'ip', 'fqdn', 'owner', 'env', 'criticality', 'sla_target',
               'contacts', 'dependencies', 'description', 'tags', 'notes')
CHANGE_FIELDS = ('title', 'category', 'severity', 'status', 'author', 'vm_name', 'cluster_id', 'description', 'ticket')


def _migrate_legacy_file(d: Path):
    """Reprend une base créée sous l'ancien nom du projet (armony.db)."""
    if (d / 'harmony.db').exists() or not (d / 'armony.db').exists():
        return
    # -wal/-shm d'abord : ils contiennent des écritures pas encore fusionnées
    for suffix in ('-wal', '-shm', ''):
        old = d / f'armony.db{suffix}'
        if old.exists():
            old.rename(d / f'harmony.db{suffix}')
    logger.info('[db] armony.db renommée en harmony.db')


def _migrate_legacy_tables(c: sqlite3.Connection):
    tables = {r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    for name in ('users', 'sessions'):
        old, new = f'armony_{name}', f'harmony_{name}'
        if old in tables and new not in tables:
            c.execute(f'ALTER TABLE {old} RENAME TO {new}')


def _migrate_dr_plans(c: sqlite3.Connection):
    """L'ancienne table perdait une partie du plan, et notait des tests qui n'en étaient pas."""
    if 'test_details' in {r['name'] for r in c.execute('PRAGMA table_info(dr_plans)')}:
        return
    for column in ("vm_names TEXT NOT NULL DEFAULT ''", "responsible TEXT NOT NULL DEFAULT ''",
                   "priority TEXT NOT NULL DEFAULT 'medium'", 'test_result TEXT',
                   "test_details TEXT NOT NULL DEFAULT '[]'"):
        c.execute(f'ALTER TABLE dr_plans ADD COLUMN {column}')
    for r in c.execute('SELECT id, steps FROM dr_plans').fetchall():
        try:
            steps = json.loads(r['steps'] or '""')
        except ValueError:
            steps = r['steps']
        steps = steps if isinstance(steps, str) else '\n'.join(map(str, steps))
        c.execute('UPDATE dr_plans SET steps=?, last_tested=NULL WHERE id=?', (steps, r['id']))


def _purge_audit_secrets(c: sqlite3.Connection):
    """Une seule fois : retire les secrets que l'ancien journal d'audit gardait en clair."""
    if c.execute('PRAGMA user_version').fetchone()[0] >= 1:
        return
    from harmony.auth.audit_filter import clean_summary
    rows = c.execute("SELECT id, body_summary FROM audit_log WHERE body_summary != ''").fetchall()
    c.executemany('UPDATE audit_log SET body_summary=? WHERE id=?',
                  [(clean_summary(r['body_summary']), r['id']) for r in rows])
    c.commit()
    if rows:
        # Sans cela, les anciennes valeurs restent lisibles dans le fichier
        c.execute('VACUUM')
        logger.info(f'[db] Journal d\'audit nettoyé ({len(rows)} entrées)')
    c.execute('PRAGMA user_version = 1')


def _purge_clear_sessions(c: sqlite3.Connection):
    """Une seule fois : ferme les sessions dont le jeton était gardé en clair."""
    if c.execute('PRAGMA user_version').fetchone()[0] >= 2:
        return
    closed = c.execute('DELETE FROM harmony_sessions').rowcount
    c.commit()
    if closed:
        c.execute('VACUUM')  # sinon les jetons restent lisibles dans le fichier
        logger.info(f'[db] {closed} ancienne(s) session(s) fermée(s) : se reconnecter')
    c.execute('PRAGMA user_version = 2')


def init(data_dir: str = None):
    global _db_path
    d = data_dir or os.environ.get('HARMONY_DATA_DIR', './data')
    Path(d).mkdir(parents=True, exist_ok=True)
    _migrate_legacy_file(Path(d))
    _db_path = str(Path(d) / 'harmony.db')
    with _lock, _conn() as c:
        _migrate_legacy_tables(c)
        c.execute('''
            CREATE TABLE IF NOT EXISTS clusters (
                id          TEXT PRIMARY KEY,
                name        TEXT NOT NULL,
                host        TEXT NOT NULL,
                port        INTEGER DEFAULT 8006,
                auth_type   TEXT NOT NULL,   -- 'token' | 'password'
                credentials TEXT NOT NULL,   -- JSON chiffré Fernet
                verify_ssl  INTEGER DEFAULT 0,
                created_at  TEXT DEFAULT (datetime('now'))
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS alert_rules (
                id          TEXT PRIMARY KEY,
                name        TEXT NOT NULL,
                cluster_id  TEXT NOT NULL,
                node        TEXT,            -- NULL = tous les noeuds
                metric      TEXT NOT NULL,   -- cpu | mem | disk | swap
                threshold   REAL NOT NULL,   -- pourcentage 0-100
                severity    TEXT NOT NULL DEFAULT 'warning',  -- warning | critical
                webhook_url TEXT,
                webhook_type TEXT DEFAULT 'generic',  -- generic | slack | discord
                enabled     INTEGER DEFAULT 1,
                created_at  TEXT DEFAULT (datetime('now'))
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS alert_events (
                id          TEXT PRIMARY KEY,
                rule_id     TEXT NOT NULL,
                rule_name   TEXT NOT NULL,
                cluster_id  TEXT NOT NULL,
                node        TEXT NOT NULL,
                metric      TEXT NOT NULL,
                value       REAL NOT NULL,
                threshold   REAL NOT NULL,
                severity    TEXT NOT NULL,
                status      TEXT NOT NULL DEFAULT 'active',  -- active | resolved
                fired_at    TEXT NOT NULL DEFAULT (datetime('now')),
                resolved_at TEXT
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS schedules (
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
                days        TEXT NOT NULL DEFAULT '0,1,2,3,4,5,6',
                enabled     INTEGER DEFAULT 1,
                last_run    TEXT,
                created_at  TEXT DEFAULT (datetime('now'))
            )
        ''')
        for column in ('storage TEXT', 'last_error TEXT', 'last_status TEXT', 'keep_last INTEGER'):
            try:
                c.execute(f'ALTER TABLE schedules ADD COLUMN {column}')
            except sqlite3.OperationalError:
                pass  # colonne déjà présente
        c.execute('''
            CREATE TABLE IF NOT EXISTS audit_log (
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
            )
        ''')
        try:
            c.execute("ALTER TABLE audit_log ADD COLUMN username TEXT DEFAULT ''")
        except sqlite3.OperationalError:
            pass  # colonne déjà présente
        c.execute('''
            CREATE TABLE IF NOT EXISTS harmony_users (
                id            TEXT PRIMARY KEY,
                username      TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                role          TEXT NOT NULL DEFAULT 'admin',
                totp_secret   TEXT DEFAULT NULL,
                created_at    TEXT DEFAULT (datetime('now'))
            )
        ''')
        # Migration : ajouter totp_secret si absent (DB existante avant 2FA)
        try:
            c.execute('ALTER TABLE harmony_users ADD COLUMN totp_secret TEXT DEFAULT NULL')
            c.commit()
        except sqlite3.OperationalError:
            pass  # colonne déjà présente
        for column in ("email TEXT DEFAULT ''", "display_name TEXT DEFAULT ''"):
            try:
                c.execute(f'ALTER TABLE harmony_users ADD COLUMN {column}')
            except sqlite3.OperationalError:
                pass  # colonne déjà présente
        # Migration : ajouter client_id pour utilisateurs portail client
        try:
            c.execute('ALTER TABLE harmony_users ADD COLUMN client_id TEXT DEFAULT NULL')
            c.commit()
        except sqlite3.OperationalError:
            pass  # colonne déjà présente
        # Migration : ajouter type si absent (DB existante avant multi-hyperviseur)
        try:
            c.execute("ALTER TABLE clusters ADD COLUMN type TEXT DEFAULT 'proxmox'")
            c.commit()
        except sqlite3.OperationalError:
            pass  # colonne déjà présente
        c.execute('''
            CREATE TABLE IF NOT EXISTS harmony_sessions (
                token      TEXT PRIMARY KEY,
                user_id    TEXT NOT NULL,
                created_at TEXT DEFAULT (datetime('now')),
                expires_at TEXT NOT NULL
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS backup_policies (
                id             TEXT PRIMARY KEY,
                name           TEXT NOT NULL,
                cluster_id     TEXT NOT NULL,
                storage        TEXT NOT NULL,
                retention_days INTEGER DEFAULT 7,
                compress       TEXT DEFAULT 'lzo',
                created_at     TEXT NOT NULL
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS event_webhooks (
                id           TEXT PRIMARY KEY,
                name         TEXT NOT NULL,
                url          TEXT NOT NULL,
                events       TEXT NOT NULL,
                webhook_type TEXT DEFAULT 'generic',
                enabled      INTEGER DEFAULT 1,
                created_at   TEXT NOT NULL
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS ansible_playbooks (
                id         TEXT PRIMARY KEY,
                name       TEXT NOT NULL,
                content    TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS ansible_jobs (
                id          TEXT PRIMARY KEY,
                playbook_id TEXT,
                hosts       TEXT,
                status      TEXT DEFAULT 'running',
                output      TEXT DEFAULT '',
                created_at  TEXT NOT NULL,
                updated_at  TEXT NOT NULL
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS notification_channels (
                id         TEXT PRIMARY KEY,
                type       TEXT NOT NULL,
                config     TEXT NOT NULL DEFAULT '{}',
                enabled    INTEGER DEFAULT 1,
                created_at TEXT DEFAULT (datetime('now'))
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS k8s_clusters (
                id         TEXT PRIMARY KEY,
                cluster_id TEXT NOT NULL,
                name       TEXT NOT NULL,
                api_url    TEXT NOT NULL,
                token      TEXT DEFAULT '',
                kubeconfig TEXT DEFAULT '',
                vm_ids     TEXT DEFAULT '[]',
                created_at TEXT DEFAULT (datetime('now'))
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS ipam_reservations (
                id         TEXT PRIMARY KEY,
                ip         TEXT NOT NULL,
                label      TEXT DEFAULT '',
                vm_id      TEXT DEFAULT '',
                cluster_id TEXT DEFAULT '',
                created_at TEXT DEFAULT (datetime('now'))
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS cost_config (
                id              TEXT PRIMARY KEY DEFAULT 'default',
                cpu_per_hour    REAL DEFAULT 0.005,
                ram_gb_per_hour REAL DEFAULT 0.002,
                disk_gb_per_month REAL DEFAULT 0.05,
                electricity_kwh REAL DEFAULT 0.15,
                power_per_node_w REAL DEFAULT 150,
                updated_at      TEXT DEFAULT (datetime('now'))
            )
        ''')
        # Jamais vérifiées, ces anciennes clés ne doivent pas se mettre à marcher
        c.execute('DROP TABLE IF EXISTS api_keys')
        c.execute('DROP TABLE IF EXISTS rbac_roles')
        c.execute('''
            CREATE TABLE IF NOT EXISTS access_keys (
                id          TEXT PRIMARY KEY,
                name        TEXT NOT NULL,
                role        TEXT NOT NULL,
                secret_hash TEXT UNIQUE NOT NULL,
                user_id     TEXT NOT NULL,   -- qui l'a créée
                created_at  TEXT NOT NULL,
                expires_at  TEXT,            -- NULL = jamais
                last_used   TEXT
            )
        ''')
        # Certificats retenus à la première connexion (harmony/trust.py)
        c.execute('''
            CREATE TABLE IF NOT EXISTS trusted_certificates (
                host        TEXT NOT NULL,
                port        INTEGER NOT NULL,
                fingerprint TEXT NOT NULL,
                since       TEXT NOT NULL DEFAULT (datetime('now')),
                PRIMARY KEY (host, port)
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS postinstall_scripts (
                id         TEXT PRIMARY KEY,
                name       TEXT NOT NULL,
                content    TEXT NOT NULL,
                type       TEXT DEFAULT 'shell',
                created_at TEXT
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS postinstall_jobs (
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
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS vm_discoveries (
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
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS pfsense_connections (
                vm_key         TEXT PRIMARY KEY,
                host           TEXT,
                user           TEXT,
                password       TEXT,
                port           INTEGER DEFAULT 443,
                last_connected TEXT
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS credentials (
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
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS maintenance_sessions (
                id              TEXT PRIMARY KEY,
                cluster_id      TEXT NOT NULL,
                node            TEXT NOT NULL,
                status          TEXT DEFAULT 'planned',
                target_nodes    TEXT DEFAULT '[]',
                vm_migrations   TEXT DEFAULT '[]',
                reason          TEXT DEFAULT '',
                started_at      TEXT,
                ended_at        TEXT,
                created_at      TEXT
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS wireguard_servers (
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
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS wireguard_peers (
                id             TEXT PRIMARY KEY,
                server_id      TEXT NOT NULL,
                name           TEXT,
                public_key     TEXT,
                private_key    TEXT,
                allowed_ips    TEXT,
                preshared_key  TEXT,
                created_at     TEXT
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS zammad_config (
                id               INTEGER PRIMARY KEY DEFAULT 1,
                url              TEXT DEFAULT '',
                token            TEXT DEFAULT '',
                group_name       TEXT DEFAULT 'Users',
                customer_email   TEXT DEFAULT 'harmony@local',
                enabled          INTEGER DEFAULT 0,
                auto_alert       INTEGER DEFAULT 1,
                auto_maintenance INTEGER DEFAULT 1
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS cross_migrations (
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
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS plugin_registry (
                id           TEXT PRIMARY KEY,
                enabled      INTEGER DEFAULT 0,
                settings_json TEXT DEFAULT '{}',
                installed_at TEXT,
                updated_at   TEXT
            )
        ''')
        # ── Knowledge Base (RAG) ──────────────────────────────────────────────
        c.execute('''
            CREATE TABLE IF NOT EXISTS kb_articles (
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
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS kb_embeddings (
                id            TEXT PRIMARY KEY,
                content       TEXT NOT NULL,
                embedding     BLOB,
                source        TEXT DEFAULT 'ticket',
                metadata_json TEXT DEFAULT '{}'
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS kb_config (
                id                INTEGER PRIMARY KEY DEFAULT 1,
                llm_provider      TEXT DEFAULT 'none',
                claude_api_key    TEXT DEFAULT '',
                ollama_url        TEXT DEFAULT 'http://localhost:11434',
                ollama_model      TEXT DEFAULT 'llama3',
                embedding_backend TEXT DEFAULT 'auto',
                last_sync_at      TEXT,
                tickets_indexed   INTEGER DEFAULT 0
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS change_freeze (
                id         TEXT PRIMARY KEY,
                title      TEXT NOT NULL,
                start_dt   TEXT NOT NULL,
                end_dt     TEXT NOT NULL,
                reason     TEXT DEFAULT '',
                severity   TEXT DEFAULT 'soft',
                created_by TEXT DEFAULT 'admin',
                created_at TEXT
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS oidc_config (
                id               INTEGER PRIMARY KEY DEFAULT 1,
                enabled          INTEGER DEFAULT 0,
                provider_name    TEXT DEFAULT 'custom',
                client_id        TEXT DEFAULT '',
                client_secret    TEXT DEFAULT '',
                discovery_url    TEXT DEFAULT '',
                redirect_uri     TEXT DEFAULT '',
                button_label     TEXT DEFAULT 'Se connecter avec SSO',
                allowed_emails   TEXT NOT NULL DEFAULT ''
            )
        ''')
        try:
            c.execute("ALTER TABLE oidc_config ADD COLUMN allowed_emails TEXT NOT NULL DEFAULT ''")
        except sqlite3.OperationalError:
            pass  # colonne déjà présente
        # Comptes reliés à une identité du fournisseur SSO
        c.execute('''
            CREATE TABLE IF NOT EXISTS sso_identities (
                issuer  TEXT NOT NULL,
                subject TEXT NOT NULL,
                user_id TEXT NOT NULL,
                PRIMARY KEY (issuer, subject)
            )
        ''')
        # ── Rapports planifiés par client ────────────────────────────────────
        c.execute('''
            CREATE TABLE IF NOT EXISTS client_report_configs (
                id          TEXT PRIMARY KEY,
                client_id   TEXT NOT NULL,
                name        TEXT NOT NULL,
                frequency   TEXT NOT NULL DEFAULT 'monthly',
                send_email  INTEGER DEFAULT 0,
                email       TEXT DEFAULT '',
                include_vms INTEGER DEFAULT 1,
                include_costs INTEGER DEFAULT 1,
                enabled     INTEGER DEFAULT 1,
                last_run    TEXT,
                created_at  TEXT DEFAULT (datetime('now'))
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS client_report_history (
                id          TEXT PRIMARY KEY,
                config_id   TEXT NOT NULL,
                client_id   TEXT NOT NULL,
                client_name TEXT NOT NULL,
                generated_at TEXT NOT NULL,
                format      TEXT DEFAULT 'html',
                content     TEXT NOT NULL,
                sent_email  INTEGER DEFAULT 0
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS smtp_config (
                id       INTEGER PRIMARY KEY DEFAULT 1,
                host     TEXT DEFAULT '',
                port     INTEGER DEFAULT 587,
                username TEXT DEFAULT '',
                password TEXT DEFAULT '',
                use_tls  INTEGER DEFAULT 1,
                from_addr TEXT DEFAULT ''
            )
        ''')
        # ── Clients (multi-tenant) ────────────────────────────────────────────
        c.execute('''
            CREATE TABLE IF NOT EXISTS clients (
                id          TEXT PRIMARY KEY,
                name        TEXT NOT NULL,
                company     TEXT DEFAULT '',
                email       TEXT DEFAULT '',
                phone       TEXT DEFAULT '',
                address     TEXT DEFAULT '',
                notes       TEXT DEFAULT '',
                color       TEXT DEFAULT '#6366f1',
                created_at  TEXT DEFAULT (datetime('now')),
                updated_at  TEXT DEFAULT (datetime('now'))
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS client_resources (
                id          TEXT PRIMARY KEY,
                client_id   TEXT NOT NULL,
                cluster_id  TEXT NOT NULL,
                node        TEXT NOT NULL,
                vmid        INTEGER NOT NULL,
                vmtype      TEXT DEFAULT 'qemu',
                vm_name     TEXT DEFAULT '',
                created_at  TEXT DEFAULT (datetime('now'))
            )
        ''')
        # ── Notes / commentaires par VM ───────────────────────────────────────
        c.execute('''
            CREATE TABLE IF NOT EXISTS vm_notes (
                id          TEXT PRIMARY KEY,
                cluster_id  TEXT NOT NULL,
                vmid        INTEGER NOT NULL,
                author      TEXT NOT NULL,
                body        TEXT NOT NULL,
                created_at  TEXT DEFAULT (datetime('now'))
            )
        ''')
        # ── SLA / Uptime tracking ─────────────────────────────────────────────
        c.execute('''
            CREATE TABLE IF NOT EXISTS availability (  -- période pendant laquelle une VM est restée en marche, ou arrêtée
                id         INTEGER PRIMARY KEY,
                cluster_id TEXT NOT NULL,
                vmid       INTEGER NOT NULL,
                vm_name    TEXT NOT NULL,
                up         INTEGER NOT NULL,
                started    REAL NOT NULL,   -- secondes depuis 1970
                ended      REAL NOT NULL
            )
        ''')
        c.execute('CREATE INDEX IF NOT EXISTS availability_vm ON availability (cluster_id, vmid, id)')
        # ── SSL Certificates ──────────────────────────────────────────────────
        c.execute('''
            CREATE TABLE IF NOT EXISTS ssl_certificates (
                id          TEXT PRIMARY KEY,
                name        TEXT NOT NULL,
                domain      TEXT NOT NULL,
                cluster_id  TEXT DEFAULT '',
                vmid        INTEGER DEFAULT 0,
                vm_name     TEXT DEFAULT '',
                issuer      TEXT DEFAULT '',
                expires_at  TEXT NOT NULL,
                auto_renew  INTEGER DEFAULT 0,
                notes       TEXT DEFAULT '',
                created_at  TEXT DEFAULT (datetime('now'))
            )
        ''')
        # ── Config snapshots (drift detection) ───────────────────────────────
        c.execute('''
            CREATE TABLE IF NOT EXISTS config_snapshots (
                id          TEXT PRIMARY KEY,
                cluster_id  TEXT NOT NULL,
                vmid        INTEGER NOT NULL,
                vm_name     TEXT DEFAULT '',
                config      TEXT NOT NULL,
                label       TEXT DEFAULT 'auto',
                snapped_at  TEXT DEFAULT (datetime('now'))
            )
        ''')
        # ── SSH key inventory ─────────────────────────────────────────────────
        c.execute('''
            CREATE TABLE IF NOT EXISTS ssh_keys (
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
            )
        ''')
        # ── Runbooks ──────────────────────────────────────────────────────────
        c.execute('''
            CREATE TABLE IF NOT EXISTS runbooks (
                id          TEXT PRIMARY KEY,
                title       TEXT NOT NULL,
                description TEXT DEFAULT '',
                category    TEXT DEFAULT 'general',
                content     TEXT DEFAULT '',
                tags        TEXT DEFAULT '',
                created_at  TEXT DEFAULT (datetime('now')),
                updated_at  TEXT DEFAULT (datetime('now'))
            )
        ''')
        # ── DR Plans ──────────────────────────────────────────────────────────
        c.execute('''
            CREATE TABLE IF NOT EXISTS dr_plans (
                id              TEXT PRIMARY KEY,
                name            TEXT NOT NULL,
                description     TEXT DEFAULT '',
                source_cluster  TEXT DEFAULT '',
                target_cluster  TEXT DEFAULT '',
                vms             TEXT DEFAULT '[]',
                steps           TEXT DEFAULT '[]',
                rto_minutes     INTEGER DEFAULT 60,
                rpo_minutes     INTEGER DEFAULT 240,
                last_tested     TEXT DEFAULT NULL,
                status          TEXT DEFAULT 'draft',
                created_at      TEXT DEFAULT (datetime('now'))
            )
        ''')
        _migrate_dr_plans(c)
        # ── Patch status cache ────────────────────────────────────────────────
        c.execute('''
            CREATE TABLE IF NOT EXISTS patch_status (
                cluster_id  TEXT NOT NULL,
                node        TEXT NOT NULL,
                packages    TEXT DEFAULT '[]',
                scanned_at  TEXT DEFAULT (datetime('now')),
                PRIMARY KEY (cluster_id, node)
            )
        ''')
        # ── Règles d'alerte configurables (metric/operator/threshold/scope) ───
        # Note : table distincte de `alert_rules` (évaluateur de fond par nœud),
        # cette table sert aux règles configurables évaluées à la demande.
        c.execute('''
            CREATE TABLE IF NOT EXISTS alert_rules_cfg (
                id          TEXT PRIMARY KEY,
                name        TEXT NOT NULL,
                metric      TEXT NOT NULL,   -- cpu | memory | disk
                operator    TEXT NOT NULL,   -- gt | lt
                threshold   REAL NOT NULL,
                scope       TEXT NOT NULL,   -- vm | node | cluster
                target      TEXT DEFAULT '', -- vmid ou node ou ''
                cluster_id  TEXT DEFAULT '',
                enabled     INTEGER DEFAULT 1,
                created_at  TEXT DEFAULT (datetime('now'))
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS backup_verifications (
                cluster_id  TEXT NOT NULL,
                volid       TEXT NOT NULL,
                status      TEXT NOT NULL,   -- ok | corrupt | failed
                message     TEXT DEFAULT '',
                size_bytes  INTEGER NOT NULL,
                verified_at TEXT NOT NULL,
                duration_s  INTEGER NOT NULL,
                PRIMARY KEY (cluster_id, volid)
            )
        ''')
        c.execute('''
            CREATE TABLE IF NOT EXISTS cmdb_entries (
                id TEXT PRIMARY KEY, updated_at TEXT NOT NULL, vmid INTEGER NOT NULL DEFAULT 0,
                ''' + ', '.join(f"{f} TEXT NOT NULL DEFAULT ''" for f in CMDB_FIELDS) + ')')
        c.execute('''
            CREATE TABLE IF NOT EXISTS change_log (
                id TEXT PRIMARY KEY, ts TEXT NOT NULL,
                ''' + ', '.join(f"{f} TEXT NOT NULL DEFAULT ''" for f in CHANGE_FIELDS) + ')')
        c.commit()
        _purge_audit_secrets(c)
        count = crypto.reencrypt_database(c)
        if count:
            logger.info(f'[db] {count} secret(s) (re)chiffré(s) avec la clé actuelle')
        _purge_clear_sessions(c)
    logger.info(f'[db] Base de données initialisée: {_db_path}')


def _encrypt(data: dict) -> str:
    return crypto.encrypt(json.dumps(data))


def _decrypt(blob: str) -> dict:
    return json.loads(crypto.decrypt(blob))


# ── CRUD clusters ─────────────────────────────────────────────────────────────

def save_cluster(cluster_id: str, name: str, host: str, port: int,
                 auth_type: str, credentials: dict, verify_ssl: bool = False,
                 cluster_type: str = 'proxmox'):
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO clusters (id, name, host, port, auth_type, credentials, verify_ssl, type)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                name=excluded.name, host=excluded.host, port=excluded.port,
                auth_type=excluded.auth_type, credentials=excluded.credentials,
                verify_ssl=excluded.verify_ssl, type=excluded.type
        ''', (cluster_id, name, host, port, auth_type, _encrypt(credentials), int(verify_ssl), cluster_type))
        c.commit()


def load_all_clusters() -> List[Dict]:
    with _lock, _conn() as c:
        rows = c.execute('SELECT * FROM clusters ORDER BY created_at').fetchall()
    result = []
    for r in rows:
        try:
            creds = _decrypt(r['credentials'])
        except Exception:
            creds = {}
        result.append({
            'id': r['id'],
            'name': r['name'],
            'host': r['host'],
            'port': r['port'],
            'auth_type': r['auth_type'],
            'credentials': creds,
            'verify_ssl': bool(r['verify_ssl']),
            'type': r['type'] if 'type' in r.keys() else 'proxmox',
        })
    return result


def delete_cluster(cluster_id: str):
    with _lock, _conn() as c:
        c.execute('DELETE FROM clusters WHERE id = ?', (cluster_id,))
        c.commit()


def get_cluster(cluster_id: str) -> Optional[Dict]:
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM clusters WHERE id = ?', (cluster_id,)).fetchone()
    if not r:
        return None
    try:
        creds = _decrypt(r['credentials'])
    except Exception:
        creds = {}
    return {
        'id': r['id'],
        'name': r['name'],
        'host': r['host'],
        'port': r['port'],
        'auth_type': r['auth_type'],
        'credentials': creds,
        'verify_ssl': bool(r['verify_ssl']),
        'type': r['type'] if 'type' in r.keys() else 'proxmox',
    }


# ── CRUD alert_rules ──────────────────────────────────────────────────────────

def save_alert_rule(rule: Dict):
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO alert_rules
              (id, name, cluster_id, node, metric, threshold, severity,
               webhook_url, webhook_type, enabled, created_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              name=excluded.name, cluster_id=excluded.cluster_id,
              node=excluded.node, metric=excluded.metric,
              threshold=excluded.threshold, severity=excluded.severity,
              webhook_url=excluded.webhook_url, webhook_type=excluded.webhook_type,
              enabled=excluded.enabled
        ''', (
            rule['id'], rule['name'], rule['cluster_id'],
            rule.get('node'), rule['metric'], float(rule['threshold']),
            rule.get('severity', 'warning'),
            crypto.seal(rule.get('webhook_url')), rule.get('webhook_type', 'generic'),
            int(rule.get('enabled', True)),
            rule.get('created_at', 'now'),
        ))
        c.commit()


def load_alert_rules(cluster_id: str = None) -> List[Dict]:
    with _lock, _conn() as c:
        if cluster_id:
            rows = c.execute(
                'SELECT * FROM alert_rules WHERE cluster_id=? ORDER BY created_at',
                (cluster_id,)
            ).fetchall()
        else:
            rows = c.execute('SELECT * FROM alert_rules ORDER BY created_at').fetchall()
    return [crypto.unseal_row('alert_rules', r) for r in rows]


def delete_alert_rule(rule_id: str):
    with _lock, _conn() as c:
        c.execute('DELETE FROM alert_rules WHERE id=?', (rule_id,))
        c.commit()


# ── CRUD alert_events ─────────────────────────────────────────────────────────

def save_alert_event(event: Dict):
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO alert_events
              (id, rule_id, rule_name, cluster_id, node, metric,
               value, threshold, severity, status, fired_at, resolved_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              status=excluded.status, resolved_at=excluded.resolved_at,
              value=excluded.value
        ''', (
            event['id'], event['rule_id'], event['rule_name'],
            event['cluster_id'], event['node'], event['metric'],
            float(event['value']), float(event['threshold']),
            event['severity'], event['status'],
            event.get('fired_at'), event.get('resolved_at'),
        ))
        c.commit()


def load_alert_events(status: str = None, limit: int = 100) -> List[Dict]:
    with _lock, _conn() as c:
        if status:
            rows = c.execute(
                'SELECT * FROM alert_events WHERE status=? ORDER BY fired_at DESC LIMIT ?',
                (status, limit)
            ).fetchall()
        else:
            rows = c.execute(
                'SELECT * FROM alert_events ORDER BY fired_at DESC LIMIT ?',
                (limit,)
            ).fetchall()
    return [dict(r) for r in rows]


def get_active_event_for_rule_node(rule_id: str, node: str) -> Optional[Dict]:
    with _lock, _conn() as c:
        r = c.execute(
            'SELECT * FROM alert_events WHERE rule_id=? AND node=? AND status="active"',
            (rule_id, node)
        ).fetchone()
    return dict(r) if r else None


# ── CRUD schedules ────────────────────────────────────────────────────────────

def save_schedule(s: Dict):
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO schedules
              (id, name, cluster_id, vmid, node, vm_type, action, snap_name,
               hour, minute, days, enabled, last_run, created_at, storage, keep_last)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              name=excluded.name, cluster_id=excluded.cluster_id,
              vmid=excluded.vmid, node=excluded.node, vm_type=excluded.vm_type,
              action=excluded.action, snap_name=excluded.snap_name,
              hour=excluded.hour, minute=excluded.minute, days=excluded.days,
              enabled=excluded.enabled, last_run=excluded.last_run, storage=excluded.storage,
              keep_last=excluded.keep_last
        ''', (
            s['id'], s['name'], s['cluster_id'], int(s['vmid']),
            s['node'], s['vm_type'], s['action'], s.get('snap_name'),
            int(s['hour']), int(s.get('minute', 0)),
            s.get('days', '0,1,2,3,4,5,6'),
            int(s.get('enabled', 1)),
            s.get('last_run'),
            s.get('created_at', 'now'),
            s.get('storage'),
            s.get('keep_last'),
        ))
        c.commit()


def load_schedules(cluster_id: str = None) -> List[Dict]:
    with _lock, _conn() as c:
        if cluster_id:
            rows = c.execute(
                'SELECT * FROM schedules WHERE cluster_id=? ORDER BY created_at',
                (cluster_id,)
            ).fetchall()
        else:
            rows = c.execute('SELECT * FROM schedules ORDER BY created_at').fetchall()
    return [dict(r) for r in rows]


def delete_schedule(sid: str):
    with _lock, _conn() as c:
        c.execute('DELETE FROM schedules WHERE id=?', (sid,))
        c.commit()


def update_schedule_last_run(sid: str, ts: str, status: str, error: str = None):
    with _lock, _conn() as c:
        c.execute('UPDATE schedules SET last_run=?, last_status=?, last_error=? WHERE id=?', (ts, status, error, sid))
        c.commit()


def update_schedule_result(sid: str, status: str, error: str = None):
    """Fin d'une tâche lancée : ok ou error."""
    with _lock, _conn() as c:
        c.execute('UPDATE schedules SET last_status=?, last_error=? WHERE id=?', (status, error, sid))
        c.commit()


def forget_running_schedules():
    with _lock, _conn() as c:
        c.execute("UPDATE schedules SET last_status='unknown', last_error=? WHERE last_status='running'",
                  ('Harmony a redémarré avant la fin de la tâche : résultat inconnu',))
        c.commit()


def get_schedule(sid: str) -> Optional[Dict]:
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM schedules WHERE id=?', (sid,)).fetchone()
    return dict(r) if r else None


# ── CRUD audit_log ────────────────────────────────────────────────────────────

def save_audit_entry(method: str, path: str, status: int, duration_ms: int,
                     ip: str, user_agent: str = '', body_summary: str = '', username: str = ''):
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO audit_log (method, path, status, duration_ms, ip, user_agent, body_summary, username)
            VALUES (?,?,?,?,?,?,?,?)
        ''', (method, path, status, duration_ms, ip, user_agent, body_summary, username))
        c.commit()


def load_audit_log(limit: int = 200, method_filter: str = None) -> List[Dict]:
    with _lock, _conn() as c:
        if method_filter:
            rows = c.execute(
                'SELECT * FROM audit_log WHERE method=? ORDER BY id DESC LIMIT ?',
                (method_filter.upper(), limit)
            ).fetchall()
        else:
            rows = c.execute(
                'SELECT * FROM audit_log ORDER BY id DESC LIMIT ?',
                (limit,)
            ).fetchall()
    return [dict(r) for r in rows]


def clear_audit_log():
    with _lock, _conn() as c:
        c.execute('DELETE FROM audit_log')
        c.commit()


# ── CRUD harmony_users ─────────────────────────────────────────────────────────

def save_harmony_user(uid: str, username: str, password_hash: str, role: str = 'admin'):
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO harmony_users (id, username, password_hash, role)
            VALUES (?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              username=excluded.username, password_hash=excluded.password_hash,
              role=excluded.role
        ''', (uid, username, password_hash, role))
        c.commit()


class NameTaken(Exception):
    """Nom de compte déjà pris."""


def update_user_profile(uid: str, username: str, display_name: str, email: str):
    with _lock, _conn() as c:
        try:
            c.execute('UPDATE harmony_users SET username=?, display_name=?, email=? WHERE id=?',
                      (username, display_name, email, uid))
        except sqlite3.IntegrityError:
            raise NameTaken(username)
        c.commit()


def load_harmony_users() -> List[Dict]:
    with _lock, _conn() as c:
        rows = c.execute('SELECT * FROM harmony_users ORDER BY created_at').fetchall()
    return [dict(r) for r in rows]


def get_harmony_user(uid: str) -> Optional[Dict]:
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM harmony_users WHERE id=?', (uid,)).fetchone()
    return dict(r) if r else None


def get_harmony_user_by_username(username: str) -> Optional[Dict]:
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM harmony_users WHERE username=?', (username,)).fetchone()
    return dict(r) if r else None


def delete_harmony_user(uid: str):
    with _lock, _conn() as c:
        c.execute('DELETE FROM harmony_users WHERE id=?', (uid,))
        c.execute('DELETE FROM sso_identities WHERE user_id=?', (uid,))
        c.execute('DELETE FROM harmony_sessions WHERE user_id=?', (uid,))
        c.commit()


class LastAdmin(Exception):
    """Il ne resterait aucun admin capable de se connecter avec un mot de passe."""


def _keep_an_admin(c: sqlite3.Connection):
    """À appeler avant de valider. Le SSO ne compte pas : il peut tomber en panne."""
    if not c.execute("SELECT 1 FROM harmony_users WHERE role='admin'"
                     ' AND id NOT IN (SELECT user_id FROM sso_identities)').fetchone():
        c.rollback()
        raise LastAdmin


def remove_user(uid: str):
    """Supprime un compte et ferme ses sessions ; LastAdmin si c'est le dernier admin."""
    with _lock, _conn() as c:
        c.execute('DELETE FROM harmony_users WHERE id=?', (uid,))
        _keep_an_admin(c)
        c.execute('DELETE FROM sso_identities WHERE user_id=?', (uid,))
        c.execute('DELETE FROM harmony_sessions WHERE user_id=?', (uid,))
        c.commit()


def set_user_role(uid: str, role: str):
    """Change le rôle et ferme les sessions ; LastAdmin si c'est le dernier admin."""
    with _lock, _conn() as c:
        c.execute('UPDATE harmony_users SET role=? WHERE id=?', (role, uid))
        _keep_an_admin(c)
        c.execute('DELETE FROM harmony_sessions WHERE user_id=?', (uid,))
        c.commit()


# Émetteur des identités venant de l'annuaire (celui du SSO est une adresse web)
LDAP = 'ldap'


def ldap_user_ids() -> set:
    with _lock, _conn() as c:
        return {r['user_id'] for r in c.execute('SELECT user_id FROM sso_identities WHERE issuer=?', (LDAP,))}


def sso_user_ids() -> set:
    """Comptes sans mot de passe dans Harmony : SSO et LDAP."""
    with _lock, _conn() as c:
        return {r['user_id'] for r in c.execute('SELECT user_id FROM sso_identities')}


def get_sso_user(issuer: str, subject: str) -> Optional[Dict]:
    """Compte relié à cette identité SSO."""
    with _lock, _conn() as c:
        r = c.execute('SELECT u.* FROM harmony_users u JOIN sso_identities s ON s.user_id = u.id '
                      'WHERE s.issuer=? AND s.subject=?', (issuer, subject)).fetchone()
    return dict(r) if r else None


def link_sso_user(issuer: str, subject: str, uid: str):
    with _lock, _conn() as c:
        c.execute('INSERT OR REPLACE INTO sso_identities (issuer, subject, user_id) VALUES (?,?,?)',
                  (issuer, subject, uid))
        c.commit()


def set_user_password(uid: str, password_hash: str):
    """Change le mot de passe et ferme les sessions ouvertes."""
    with _lock, _conn() as c:
        c.execute('UPDATE harmony_users SET password_hash=? WHERE id=?', (password_hash, uid))
        c.execute('DELETE FROM harmony_sessions WHERE user_id=?', (uid,))
        c.commit()


# ── Vérification des sauvegardes ─────────────────────────────────────────────

def save_backup_verification(cluster_id: str, volid: str, status: str, message: str,
                             size_bytes: int, verified_at: str, duration_s: int):
    with _lock, _conn() as c:
        c.execute('''
            INSERT OR REPLACE INTO backup_verifications
              (cluster_id, volid, status, message, size_bytes, verified_at, duration_s)
            VALUES (?,?,?,?,?,?,?)
        ''', (cluster_id, volid, status, message, size_bytes, verified_at, duration_s))
        c.commit()


def load_backup_verifications(cluster_id: str) -> Dict[str, Dict]:
    """Derniers contrôles d'un cluster, par volid."""
    with _lock, _conn() as c:
        rows = c.execute('SELECT * FROM backup_verifications WHERE cluster_id=?',
                         (cluster_id,)).fetchall()
    return {r['volid']: dict(r) for r in rows}


# ── CRUD harmony_sessions ──────────────────────────────────────────────────────

# La base ne garde qu'une empreinte des jetons : la voler ne permet pas de se connecter.

def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode('utf-8', 'surrogatepass')).hexdigest()


def save_harmony_session(token: str, user_id: str, expires_at: str):
    with _lock, _conn() as c:
        c.execute('DELETE FROM harmony_sessions WHERE expires_at < ?',
                  (datetime.now(timezone.utc).isoformat(),))
        c.execute('''
            INSERT INTO harmony_sessions (token, user_id, expires_at)
            VALUES (?,?,?)
            ON CONFLICT(token) DO UPDATE SET expires_at=excluded.expires_at
        ''', (_token_hash(token), user_id, expires_at))
        c.commit()


def get_harmony_session(token: str) -> Optional[Dict]:
    with _lock, _conn() as c:
        r = c.execute('SELECT user_id, expires_at FROM harmony_sessions WHERE token=?',
                      (_token_hash(token),)).fetchone()
    return dict(r) if r else None


def delete_harmony_session(token: str):
    with _lock, _conn() as c:
        c.execute('DELETE FROM harmony_sessions WHERE token=?', (_token_hash(token),))
        c.commit()


def close_sessions(uid: str):
    with _lock, _conn() as c:
        c.execute('DELETE FROM harmony_sessions WHERE user_id=?', (uid,))
        c.commit()


# ── CRUD backup_policies ──────────────────────────────────────────────────────

def save_backup_policy(policy: Dict):
    """Insère ou met à jour une politique de backup."""
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO backup_policies (id, name, cluster_id, storage, retention_days, compress, created_at)
            VALUES (?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              name=excluded.name, cluster_id=excluded.cluster_id,
              storage=excluded.storage, retention_days=excluded.retention_days,
              compress=excluded.compress
        ''', (
            policy['id'], policy['name'], policy['cluster_id'],
            policy['storage'],
            int(policy.get('retention_days', 7)),
            policy.get('compress', 'lzo'),
            policy.get('created_at', ''),
        ))
        c.commit()


def load_backup_policies() -> List[Dict]:
    """Retourne toutes les politiques de backup."""
    with _lock, _conn() as c:
        rows = c.execute('SELECT * FROM backup_policies ORDER BY created_at').fetchall()
    return [dict(r) for r in rows]


def get_backup_policy(pid: str) -> Optional[Dict]:
    """Retourne une politique de backup par ID."""
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM backup_policies WHERE id=?', (pid,)).fetchone()
    return dict(r) if r else None


def delete_backup_policy(pid: str):
    """Supprime une politique de backup."""
    with _lock, _conn() as c:
        c.execute('DELETE FROM backup_policies WHERE id=?', (pid,))
        c.commit()


# ── TOTP (2FA) ────────────────────────────────────────────────────────────────

def save_totp_secret(user_id: str, secret: Optional[str]):
    """Sauvegarde ou efface le secret TOTP d'un utilisateur."""
    with _lock, _conn() as c:
        c.execute('UPDATE harmony_users SET totp_secret=? WHERE id=?', (crypto.seal(secret), user_id))
        c.commit()


def get_totp_secret(user_id: str) -> Optional[str]:
    """Retourne le secret TOTP de l'utilisateur (None si non configuré)."""
    with _lock, _conn() as c:
        r = c.execute('SELECT totp_secret FROM harmony_users WHERE id=?', (user_id,)).fetchone()
    return crypto.unseal(r['totp_secret']) if r else None


# ── CRUD cross_migrations ─────────────────────────────────────────────────────

def save_cross_migration(job: Dict):
    """Insère un nouveau job de migration inter-hyperviseur."""
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO cross_migrations
              (id, status, source_cluster, source_vmid, source_node, source_type,
               target_cluster, target_vmid, target_node, target_storage, strategy,
               network_mapping, options, steps, error, created_at, updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        ''', (
            job['id'], job.get('status', 'pending'),
            job['source_cluster'], job['source_vmid'], job['source_node'], job['source_type'],
            job['target_cluster'], int(job['target_vmid']), job['target_node'],
            job['target_storage'], job['strategy'],
            job.get('network_mapping', '{}'),
            job.get('options', '{}'),
            job.get('steps', '[]'),
            job.get('error'),
            job['created_at'], job['updated_at'],
        ))
        c.commit()


def update_cross_migration(job_id: str, **kwargs):
    """Met à jour les champs spécifiés d'un job de migration."""
    import json as _json
    from datetime import datetime as _dt
    if not kwargs:
        return
    kwargs['updated_at'] = _dt.utcnow().isoformat()
    cols = ', '.join(f'{k}=?' for k in kwargs)
    vals = list(kwargs.values()) + [job_id]
    with _lock, _conn() as c:
        c.execute(f'UPDATE cross_migrations SET {cols} WHERE id=?', vals)
        c.commit()


def get_cross_migration(job_id: str) -> Optional[Dict]:
    """Retourne un job de migration par son ID."""
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM cross_migrations WHERE id=?', (job_id,)).fetchone()
    return dict(r) if r else None


def list_cross_migrations(limit: int = 50) -> List[Dict]:
    """Liste les jobs de migration, du plus récent au plus ancien."""
    with _lock, _conn() as c:
        rows = c.execute(
            'SELECT * FROM cross_migrations ORDER BY created_at DESC LIMIT ?',
            (limit,)
        ).fetchall()
    return [dict(r) for r in rows]


def delete_cross_migration(job_id: str):
    """Supprime un job de migration."""
    with _lock, _conn() as c:
        c.execute('DELETE FROM cross_migrations WHERE id=?', (job_id,))
        c.commit()


# ── CRUD event_webhooks ───────────────────────────────────────────────────────

def save_event_webhook(wh: Dict):
    """Insère ou met à jour un webhook d'événement."""
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO event_webhooks (id, name, url, events, webhook_type, enabled, created_at)
            VALUES (?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              name=excluded.name, url=excluded.url, events=excluded.events,
              webhook_type=excluded.webhook_type, enabled=excluded.enabled
        ''', (
            wh['id'], wh['name'], crypto.seal(wh['url']),
            wh['events'],
            wh.get('webhook_type', 'generic'),
            int(wh.get('enabled', 1)),
            wh.get('created_at', ''),
        ))
        c.commit()


def load_event_webhooks() -> List[Dict]:
    """Retourne tous les webhooks d'événements."""
    with _lock, _conn() as c:
        rows = c.execute('SELECT * FROM event_webhooks ORDER BY created_at').fetchall()
    return [crypto.unseal_row('event_webhooks', r) for r in rows]


def get_event_webhook(wh_id: str) -> Optional[Dict]:
    """Retourne un webhook par ID."""
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM event_webhooks WHERE id=?', (wh_id,)).fetchone()
    return crypto.unseal_row('event_webhooks', r) if r else None


def delete_event_webhook(wh_id: str):
    """Supprime un webhook d'événement."""
    with _lock, _conn() as c:
        c.execute('DELETE FROM event_webhooks WHERE id=?', (wh_id,))
        c.commit()


# ── CRUD ansible_playbooks ────────────────────────────────────────────────────

def save_ansible_playbook(pid: str, name: str, content: str, created_at: str):
    """Insère ou met à jour un playbook Ansible."""
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO ansible_playbooks (id, name, content, created_at)
            VALUES (?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              name=excluded.name, content=excluded.content
        ''', (pid, name, content, created_at))
        c.commit()


def load_ansible_playbooks() -> List[Dict]:
    """Retourne tous les playbooks Ansible."""
    with _lock, _conn() as c:
        rows = c.execute('SELECT * FROM ansible_playbooks ORDER BY created_at').fetchall()
    return [dict(r) for r in rows]


def get_ansible_playbook(pid: str) -> Optional[Dict]:
    """Retourne un playbook Ansible par ID."""
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM ansible_playbooks WHERE id=?', (pid,)).fetchone()
    return dict(r) if r else None


def delete_ansible_playbook(pid: str):
    """Supprime un playbook Ansible."""
    with _lock, _conn() as c:
        c.execute('DELETE FROM ansible_playbooks WHERE id=?', (pid,))
        c.commit()


# ── CRUD ansible_jobs ─────────────────────────────────────────────────────────

def save_ansible_job(jid: str, playbook_id: str, hosts: str,
                     status: str, output: str, created_at: str, updated_at: str):
    """Insère un nouveau job Ansible."""
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO ansible_jobs (id, playbook_id, hosts, status, output, created_at, updated_at)
            VALUES (?,?,?,?,?,?,?)
        ''', (jid, playbook_id, hosts, status, output, created_at, updated_at))
        c.commit()


def update_ansible_job(jid: str, **kwargs):
    """Met à jour les champs spécifiés d'un job Ansible."""
    from datetime import datetime as _dt, timezone as _tz
    if not kwargs:
        return
    kwargs['updated_at'] = _dt.now(_tz.utc).isoformat()
    cols = ', '.join(f'{k}=?' for k in kwargs)
    vals = list(kwargs.values()) + [jid]
    with _lock, _conn() as c:
        c.execute(f'UPDATE ansible_jobs SET {cols} WHERE id=?', vals)
        c.commit()


def get_ansible_job(jid: str) -> Optional[Dict]:
    """Retourne un job Ansible par ID."""
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM ansible_jobs WHERE id=?', (jid,)).fetchone()
    return dict(r) if r else None


def list_ansible_jobs(limit: int = 100) -> List[Dict]:
    """Liste les jobs Ansible du plus récent au plus ancien."""
    with _lock, _conn() as c:
        rows = c.execute(
            'SELECT * FROM ansible_jobs ORDER BY created_at DESC LIMIT ?',
            (limit,)
        ).fetchall()
    return [dict(r) for r in rows]


# ── CRUD notification_channels ────────────────────────────────────────────────

def save_notification_channel(channel: Dict):
    """Insère ou met à jour un canal de notification."""
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO notification_channels (id, type, config, enabled)
            VALUES (?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              type=excluded.type, config=excluded.config, enabled=excluded.enabled
        ''', (
            channel['id'], channel['type'],
            crypto.seal(channel.get('config', '{}')),
            int(channel.get('enabled', True)),
        ))
        c.commit()


def load_notification_channels() -> List[Dict]:
    """Retourne tous les canaux de notification."""
    with _lock, _conn() as c:
        rows = c.execute('SELECT * FROM notification_channels ORDER BY created_at').fetchall()
    return [crypto.unseal_row('notification_channels', r) for r in rows]


def get_notification_channel(channel_id: str) -> Optional[Dict]:
    """Retourne un canal par ID."""
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM notification_channels WHERE id=?', (channel_id,)).fetchone()
    return crypto.unseal_row('notification_channels', r) if r else None


def delete_notification_channel(channel_id: str):
    """Supprime un canal de notification."""
    with _lock, _conn() as c:
        c.execute('DELETE FROM notification_channels WHERE id=?', (channel_id,))
        c.commit()


# ── CRUD k8s_clusters ─────────────────────────────────────────────────────────

def save_k8s_cluster(cluster: Dict):
    """Insère ou met à jour un cluster K8s."""
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO k8s_clusters (id, cluster_id, name, api_url, token, kubeconfig, vm_ids)
            VALUES (?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              name=excluded.name, api_url=excluded.api_url,
              token=excluded.token, kubeconfig=excluded.kubeconfig, vm_ids=excluded.vm_ids
        ''', (
            cluster['id'], cluster['cluster_id'], cluster['name'],
            cluster['api_url'], crypto.seal(cluster.get('token', '')),
            crypto.seal(cluster.get('kubeconfig', '')), cluster.get('vm_ids', '[]'),
        ))
        c.commit()


def load_k8s_clusters(cluster_id: str = None) -> List[Dict]:
    """Retourne tous les clusters K8s (filtrables par proxmox cluster_id)."""
    with _lock, _conn() as c:
        if cluster_id:
            rows = c.execute(
                'SELECT * FROM k8s_clusters WHERE cluster_id=? ORDER BY created_at',
                (cluster_id,)
            ).fetchall()
        else:
            rows = c.execute('SELECT * FROM k8s_clusters ORDER BY created_at').fetchall()
    return [crypto.unseal_row('k8s_clusters', r) for r in rows]


def get_k8s_cluster(kid: str) -> Optional[Dict]:
    """Retourne un cluster K8s par ID."""
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM k8s_clusters WHERE id=?', (kid,)).fetchone()
    return crypto.unseal_row('k8s_clusters', r) if r else None


def delete_k8s_cluster(kid: str):
    """Supprime un cluster K8s."""
    with _lock, _conn() as c:
        c.execute('DELETE FROM k8s_clusters WHERE id=?', (kid,))
        c.commit()


# ── CRUD ipam_reservations ────────────────────────────────────────────────────

def save_ipam_reservation(reservation: Dict):
    """Insère une réservation IPAM."""
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO ipam_reservations (id, ip, label, vm_id, cluster_id)
            VALUES (?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              ip=excluded.ip, label=excluded.label,
              vm_id=excluded.vm_id, cluster_id=excluded.cluster_id
        ''', (
            reservation['id'], reservation['ip'],
            reservation.get('label', ''),
            reservation.get('vm_id', ''),
            reservation.get('cluster_id', ''),
        ))
        c.commit()


def load_ipam_reservations() -> List[Dict]:
    """Retourne toutes les réservations IPAM."""
    with _lock, _conn() as c:
        rows = c.execute('SELECT * FROM ipam_reservations ORDER BY created_at').fetchall()
    return [dict(r) for r in rows]


def delete_ipam_reservation(rid: str):
    """Supprime une réservation IPAM."""
    with _lock, _conn() as c:
        c.execute('DELETE FROM ipam_reservations WHERE id=?', (rid,))
        c.commit()


# ── CRUD cost_config ──────────────────────────────────────────────────────────

def save_cost_config(config: Dict):
    """Sauvegarde la configuration des coûts."""
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO cost_config
              (id, cpu_per_hour, ram_gb_per_hour, disk_gb_per_month, electricity_kwh, power_per_node_w, updated_at)
            VALUES ('default',?,?,?,?,?,datetime('now'))
            ON CONFLICT(id) DO UPDATE SET
              cpu_per_hour=excluded.cpu_per_hour,
              ram_gb_per_hour=excluded.ram_gb_per_hour,
              disk_gb_per_month=excluded.disk_gb_per_month,
              electricity_kwh=excluded.electricity_kwh,
              power_per_node_w=excluded.power_per_node_w,
              updated_at=excluded.updated_at
        ''', (
            float(config.get('cpu_per_hour', 0.005)),
            float(config.get('ram_gb_per_hour', 0.002)),
            float(config.get('disk_gb_per_month', 0.05)),
            float(config.get('electricity_kwh', 0.15)),
            float(config.get('power_per_node_w', 150)),
        ))
        c.commit()


def load_cost_config() -> Optional[Dict]:
    """Retourne la configuration des coûts."""
    with _lock, _conn() as c:
        r = c.execute("SELECT * FROM cost_config WHERE id='default'").fetchone()
    return dict(r) if r else None


# ── Clés d'API ────────────────────────────────────────────────────────────────

# Une clé ne survit pas aux droits de la personne qui l'a créée
_ACTIVE_KEY = ("EXISTS (SELECT 1 FROM harmony_users u WHERE u.id = k.user_id AND u.role = 'admin')"
               ' AND (k.expires_at IS NULL OR k.expires_at > ?)')


def _now() -> str:
    from datetime import datetime, timezone
    return datetime.now(timezone.utc).isoformat()


def save_api_key(key: Dict):
    with _lock, _conn() as c:
        c.execute('INSERT INTO access_keys (id, name, role, secret_hash, user_id, created_at, expires_at)'
                  ' VALUES (:id, :name, :role, :secret_hash, :user_id, :created_at, :expires_at)', key)
        c.commit()


def list_api_keys() -> List[Dict]:
    """Toutes les clés, sans leur empreinte."""
    with _lock, _conn() as c:
        rows = c.execute(
            f'SELECT k.id, k.name, k.role, k.created_at, k.expires_at, k.last_used,'
            f' u.username AS created_by, {_ACTIVE_KEY} AS active'
            f' FROM access_keys k LEFT JOIN harmony_users u ON u.id = k.user_id'
            f' ORDER BY k.created_at DESC', (_now(),)).fetchall()
    return [{**dict(r), 'active': bool(r['active'])} for r in rows]


def use_api_key(secret_hash: str) -> Optional[Dict]:
    """Clé valable correspondant à cette empreinte, dont l'utilisation est notée."""
    now = _now()
    with _lock, _conn() as c:
        r = c.execute(f'SELECT k.* FROM access_keys k WHERE k.secret_hash=? AND {_ACTIVE_KEY}',
                      (secret_hash, now)).fetchone()
        # À la minute près, pour ne pas écrire à chaque requête
        if r and (r['last_used'] or '')[:16] != now[:16]:
            c.execute('UPDATE access_keys SET last_used=? WHERE id=?', (now, r['id']))
            c.commit()
    return dict(r) if r else None


def revoke_api_key(key_id: str):
    with _lock, _conn() as c:
        c.execute('DELETE FROM access_keys WHERE id=?', (key_id,))
        c.commit()


# ── Certificats retenus ───────────────────────────────────────────────────────

def get_trusted_certificate(host: str, port: int) -> Optional[str]:
    with _lock, _conn() as c:
        r = c.execute('SELECT fingerprint FROM trusted_certificates WHERE host=? AND port=?',
                      (host, port)).fetchone()
    return r['fingerprint'] if r else None


def trust_certificate(host: str, port: int, fingerprint: str) -> str:
    """Retient ce certificat si c'est le premier. Retourne celui qui est retenu."""
    with _lock, _conn() as c:
        c.execute('INSERT OR IGNORE INTO trusted_certificates (host, port, fingerprint) VALUES (?,?,?)',
                  (host, port, fingerprint))
        c.commit()
        return c.execute('SELECT fingerprint FROM trusted_certificates WHERE host=? AND port=?',
                         (host, port)).fetchone()['fingerprint']


def replace_certificate(host: str, port: int, fingerprint: str):
    with _lock, _conn() as c:
        c.execute('UPDATE trusted_certificates SET fingerprint=? WHERE host=? AND port=?',
                  (fingerprint, host, port))
        c.commit()


def list_trusted_certificates() -> List[Dict]:
    with _lock, _conn() as c:
        rows = c.execute('SELECT * FROM trusted_certificates ORDER BY host, port').fetchall()
    return [dict(r) for r in rows]


def forget_certificate(host: str, port: int):
    with _lock, _conn() as c:
        c.execute('DELETE FROM trusted_certificates WHERE host=? AND port=?', (host, port))
        c.commit()


# ── CRUD postinstall_scripts ──────────────────────────────────────────────────

def save_postinstall_script(script: dict) -> None:
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO postinstall_scripts (id, name, content, type, created_at)
            VALUES (?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              name=excluded.name, content=excluded.content, type=excluded.type
        ''', (script['id'], script['name'], script['content'],
              script.get('type', 'shell'), script.get('created_at', '')))
        c.commit()


def list_postinstall_scripts() -> list:
    with _lock, _conn() as c:
        rows = c.execute('SELECT * FROM postinstall_scripts ORDER BY created_at DESC').fetchall()
    return [dict(r) for r in rows]


def get_postinstall_script(script_id: str) -> Optional[Dict]:
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM postinstall_scripts WHERE id=?', (script_id,)).fetchone()
    return dict(r) if r else None


def delete_postinstall_script(script_id: str) -> None:
    with _lock, _conn() as c:
        c.execute('DELETE FROM postinstall_scripts WHERE id=?', (script_id,))
        c.commit()


# ── CRUD postinstall_jobs ─────────────────────────────────────────────────────

def save_postinstall_job(job: dict) -> None:
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO postinstall_jobs
              (id, cluster_id, vmid, node, script_id, script_name, method,
               status, output, error, started_at, finished_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
        ''', (
            job['id'], job.get('cluster_id'), job.get('vmid'), job.get('node'),
            job.get('script_id'), job.get('script_name'), job.get('method'),
            job.get('status', 'pending'), job.get('output', ''), job.get('error', ''),
            job.get('started_at'), job.get('finished_at'),
        ))
        c.commit()


def update_postinstall_job(job_id: str, **kwargs) -> None:
    if not kwargs:
        return
    cols = ', '.join(f'{k}=?' for k in kwargs)
    vals = list(kwargs.values()) + [job_id]
    with _lock, _conn() as c:
        c.execute(f'UPDATE postinstall_jobs SET {cols} WHERE id=?', vals)
        c.commit()


def list_postinstall_jobs(cluster_id=None, vmid=None) -> list:
    with _lock, _conn() as c:
        if cluster_id and vmid is not None:
            rows = c.execute(
                'SELECT * FROM postinstall_jobs WHERE cluster_id=? AND vmid=? ORDER BY started_at DESC',
                (cluster_id, vmid)
            ).fetchall()
        elif cluster_id:
            rows = c.execute(
                'SELECT * FROM postinstall_jobs WHERE cluster_id=? ORDER BY started_at DESC',
                (cluster_id,)
            ).fetchall()
        else:
            rows = c.execute('SELECT * FROM postinstall_jobs ORDER BY started_at DESC').fetchall()
    return [dict(r) for r in rows]


def forget_running_postinstall_jobs():
    """Au démarrage d'Harmony : un script en cours à l'arrêt a un résultat inconnu."""
    with _lock, _conn() as c:
        c.execute("UPDATE postinstall_jobs SET status='unknown', "
                  "error='Harmony a redémarré pendant le script : résultat inconnu' "
                  "WHERE status IN ('running', 'pending')")
        c.commit()


def recent_postinstall_jobs(cluster_id: str = None, limit: int = 100) -> list:
    """Derniers lancements, toutes VM confondues, sans leur sortie (lue à part)."""
    columns = ('id, cluster_id, vmid, node, script_name, method, status, started_at, finished_at, '
               "substr(error, 1, 300) AS error")
    with _lock, _conn() as c:
        if cluster_id:
            rows = c.execute(f'SELECT {columns} FROM postinstall_jobs WHERE cluster_id=? '
                             'ORDER BY started_at DESC LIMIT ?', (cluster_id, limit)).fetchall()
        else:
            rows = c.execute(f'SELECT {columns} FROM postinstall_jobs ORDER BY started_at DESC LIMIT ?',
                             (limit,)).fetchall()
    return [dict(r) for r in rows]


def get_postinstall_job(job_id: str) -> Optional[Dict]:
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM postinstall_jobs WHERE id=?', (job_id,)).fetchone()
    return dict(r) if r else None


# ── CRUD vm_discoveries ───────────────────────────────────────────────────────

def save_discovery(disc: dict) -> None:
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO vm_discoveries
              (id, cluster_id, vmid, node, ssh_host, discovered_at,
               os_info, services_json, ports_json, packages_json, disk_info, memory_info)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              discovered_at=excluded.discovered_at, os_info=excluded.os_info,
              services_json=excluded.services_json, ports_json=excluded.ports_json,
              packages_json=excluded.packages_json, disk_info=excluded.disk_info,
              memory_info=excluded.memory_info
        ''', (
            disc['id'], disc.get('cluster_id'), disc.get('vmid'), disc.get('node'),
            disc.get('ssh_host'), disc.get('discovered_at'), disc.get('os_info', ''),
            disc.get('services_json', '[]'), disc.get('ports_json', '[]'),
            disc.get('packages_json', '[]'), disc.get('disk_info', ''),
            disc.get('memory_info', ''),
        ))
        c.commit()


def get_latest_discovery(cluster_id: str, vmid: int) -> Optional[Dict]:
    with _lock, _conn() as c:
        r = c.execute(
            'SELECT * FROM vm_discoveries WHERE cluster_id=? AND vmid=? ORDER BY discovered_at DESC LIMIT 1',
            (cluster_id, vmid)
        ).fetchone()
    return dict(r) if r else None


def list_discoveries(cluster_id=None) -> list:
    with _lock, _conn() as c:
        if cluster_id:
            rows = c.execute(
                '''SELECT * FROM vm_discoveries WHERE id IN (
                    SELECT id FROM vm_discoveries WHERE cluster_id=?
                    GROUP BY vmid ORDER BY discovered_at DESC
                )''',
                (cluster_id,)
            ).fetchall()
        else:
            rows = c.execute(
                '''SELECT d.* FROM vm_discoveries d
                   INNER JOIN (
                       SELECT cluster_id, vmid, MAX(discovered_at) AS md
                       FROM vm_discoveries GROUP BY cluster_id, vmid
                   ) latest ON d.cluster_id=latest.cluster_id AND d.vmid=latest.vmid AND d.discovered_at=latest.md
                   ORDER BY d.discovered_at DESC'''
            ).fetchall()
    return [dict(r) for r in rows]


# ── CRUD pfsense_connections ──────────────────────────────────────────────────

def save_pfsense_connection(vm_key: str, conn: dict) -> None:
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO pfsense_connections (vm_key, host, user, password, port, last_connected)
            VALUES (?,?,?,?,?,?)
            ON CONFLICT(vm_key) DO UPDATE SET
              host=excluded.host, user=excluded.user, password=excluded.password,
              port=excluded.port, last_connected=excluded.last_connected
        ''', (
            vm_key, conn.get('host', ''), conn.get('user', 'admin'),
            crypto.seal(conn.get('password', '')), int(conn.get('port', 443)),
            conn.get('last_connected', ''),
        ))
        c.commit()


def get_pfsense_connection(vm_key: str) -> Optional[Dict]:
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM pfsense_connections WHERE vm_key=?', (vm_key,)).fetchone()
    return crypto.unseal_row('pfsense_connections', r) if r else None


# ── Credentials (coffre-fort AES-256) ────────────────────────────────────────

def save_credential(cred: dict) -> None:
    secret_enc = crypto.encrypt(cred['secret'])
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO credentials (id, name, type, host, port, username, secret, description, tags, created_at, last_used)
            VALUES (?,?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              name=excluded.name, type=excluded.type, host=excluded.host, port=excluded.port,
              username=excluded.username, secret=excluded.secret, description=excluded.description,
              tags=excluded.tags, last_used=excluded.last_used
        ''', (
            cred['id'], cred['name'], cred['type'],
            cred.get('host', ''), int(cred.get('port', 22)),
            cred.get('username', ''), secret_enc,
            cred.get('description', ''), cred.get('tags', ''),
            cred.get('created_at', ''), cred.get('last_used'),
        ))
        c.commit()


def list_credentials(type_filter: str = None) -> list:
    with _lock, _conn() as c:
        if type_filter:
            rows = c.execute('SELECT * FROM credentials WHERE type=? ORDER BY created_at DESC', (type_filter,)).fetchall()
        else:
            rows = c.execute('SELECT * FROM credentials ORDER BY created_at DESC').fetchall()
    result = []
    for r in rows:
        d = dict(r)
        d['secret'] = '***'
        result.append(d)
    return result


def get_credential(cred_id: str) -> Optional[Dict]:
    """Retourne avec secret déchiffré (usage interne)."""
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM credentials WHERE id=?', (cred_id,)).fetchone()
    if not r:
        return None
    d = dict(r)
    try:
        d['secret'] = crypto.decrypt(d['secret'])
    except Exception:
        pass
    return d


def get_credential_public(cred_id: str) -> Optional[Dict]:
    """Retourne avec secret masqué (pour API)."""
    d = get_credential(cred_id)
    if d:
        d['secret'] = '***'
    return d


def delete_credential(cred_id: str) -> None:
    with _lock, _conn() as c:
        c.execute('DELETE FROM credentials WHERE id=?', (cred_id,))
        c.commit()


def update_credential_last_used(cred_id: str) -> None:
    from datetime import datetime as _dt, timezone as _tz
    ts = _dt.now(_tz.utc).isoformat()
    with _lock, _conn() as c:
        c.execute('UPDATE credentials SET last_used=? WHERE id=?', (ts, cred_id))
        c.commit()


# ── Maintenance sessions ──────────────────────────────────────────────────────

def save_maintenance_session(s: dict) -> None:
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO maintenance_sessions
              (id, cluster_id, node, status, target_nodes, vm_migrations, reason, started_at, ended_at, created_at)
            VALUES (?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              status=excluded.status, target_nodes=excluded.target_nodes,
              vm_migrations=excluded.vm_migrations, started_at=excluded.started_at,
              ended_at=excluded.ended_at
        ''', (
            s['id'], s['cluster_id'], s['node'],
            s.get('status', 'planned'),
            s.get('target_nodes', '[]'),
            s.get('vm_migrations', '[]'),
            s.get('reason', ''),
            s.get('started_at'), s.get('ended_at'),
            s.get('created_at', ''),
        ))
        c.commit()


def update_maintenance_session(sess_id: str, **kwargs) -> None:
    from datetime import datetime as _dt, timezone as _tz
    if not kwargs:
        return
    cols = ', '.join(f'{k}=?' for k in kwargs)
    vals = list(kwargs.values()) + [sess_id]
    with _lock, _conn() as c:
        c.execute(f'UPDATE maintenance_sessions SET {cols} WHERE id=?', vals)
        c.commit()


def get_maintenance_session(sess_id: str) -> Optional[Dict]:
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM maintenance_sessions WHERE id=?', (sess_id,)).fetchone()
    return dict(r) if r else None


def list_maintenance_sessions(cluster_id: str = None) -> list:
    with _lock, _conn() as c:
        if cluster_id:
            rows = c.execute(
                'SELECT * FROM maintenance_sessions WHERE cluster_id=? ORDER BY created_at DESC',
                (cluster_id,)
            ).fetchall()
        else:
            rows = c.execute('SELECT * FROM maintenance_sessions ORDER BY created_at DESC').fetchall()
    return [dict(r) for r in rows]


def get_active_maintenance(cluster_id: str, node: str) -> Optional[Dict]:
    with _lock, _conn() as c:
        r = c.execute(
            "SELECT * FROM maintenance_sessions WHERE cluster_id=? AND node=? AND status NOT IN ('done','cancelled') ORDER BY created_at DESC LIMIT 1",
            (cluster_id, node)
        ).fetchone()
    return dict(r) if r else None


# ── WireGuard ─────────────────────────────────────────────────────────────────

def save_wg_server(s: dict) -> None:
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO wireguard_servers
              (id, cluster_id, node, ssh_host, ssh_user, ssh_password,
               public_key, private_key, port, subnet, dns, status, created_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              ssh_host=excluded.ssh_host, ssh_user=excluded.ssh_user,
              ssh_password=excluded.ssh_password, public_key=excluded.public_key,
              private_key=excluded.private_key, port=excluded.port,
              subnet=excluded.subnet, dns=excluded.dns, status=excluded.status
        ''', (
            s['id'], s.get('cluster_id', ''), s.get('node', ''),
            s.get('ssh_host', ''), s.get('ssh_user', ''), crypto.seal(s.get('ssh_password', '')),
            s.get('public_key', ''), crypto.seal(s.get('private_key', '')),
            int(s.get('port', 51820)), s.get('subnet', '10.8.0.0/24'),
            s.get('dns', '1.1.1.1'), s.get('status', 'unknown'),
            s.get('created_at', ''),
        ))
        c.commit()


def get_wg_server(cluster_id: str, node: str) -> Optional[Dict]:
    with _lock, _conn() as c:
        r = c.execute(
            # Le plus récent : une ancienne version en créait un nouveau à chaque configuration
            'SELECT * FROM wireguard_servers WHERE cluster_id=? AND node=? ORDER BY created_at DESC, rowid DESC',
            (cluster_id, node)
        ).fetchone()
    return crypto.unseal_row('wireguard_servers', r) if r else None


def list_wg_peers(server_id: str) -> list:
    with _lock, _conn() as c:
        rows = c.execute(
            'SELECT * FROM wireguard_peers WHERE server_id=? ORDER BY created_at',
            (server_id,)
        ).fetchall()
    return [crypto.unseal_row('wireguard_peers', r) for r in rows]


def save_wg_peer(peer: dict) -> None:
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO wireguard_peers
              (id, server_id, name, public_key, private_key, allowed_ips, preshared_key, created_at)
            VALUES (?,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              name=excluded.name, public_key=excluded.public_key,
              private_key=excluded.private_key, allowed_ips=excluded.allowed_ips,
              preshared_key=excluded.preshared_key
        ''', (
            peer['id'], peer['server_id'], peer.get('name', ''),
            peer.get('public_key', ''), crypto.seal(peer.get('private_key', '')),
            peer.get('allowed_ips', ''), crypto.seal(peer.get('preshared_key', '')),
            peer.get('created_at', ''),
        ))
        c.commit()


def delete_wg_peer(peer_id: str) -> None:
    with _lock, _conn() as c:
        c.execute('DELETE FROM wireguard_peers WHERE id=?', (peer_id,))
        c.commit()


# ── Zammad config ─────────────────────────────────────────────────────────────

def save_zammad_config(cfg: dict) -> None:
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO zammad_config
              (id, url, token, group_name, customer_email, enabled, auto_alert, auto_maintenance)
            VALUES (1,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              url=excluded.url, token=excluded.token, group_name=excluded.group_name,
              customer_email=excluded.customer_email, enabled=excluded.enabled,
              auto_alert=excluded.auto_alert, auto_maintenance=excluded.auto_maintenance
        ''', (
            cfg.get('url', ''), crypto.seal(cfg.get('token', '')),
            cfg.get('group_name', 'Users'), cfg.get('customer_email', 'harmony@local'),
            int(cfg.get('enabled', 0)), int(cfg.get('auto_alert', 1)),
            int(cfg.get('auto_maintenance', 1)),
        ))
        c.commit()


def get_zammad_config() -> dict:
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM zammad_config WHERE id=1').fetchone()
    if not r:
        return {'url': '', 'token': '', 'group_name': 'Users', 'customer_email': 'harmony@local',
                'enabled': 0, 'auto_alert': 1, 'auto_maintenance': 1}
    return crypto.unseal_row('zammad_config', r)


def get_zammad_client():
    """Retourne un ZammadClient si enabled, sinon None."""
    try:
        cfg = get_zammad_config()
        if not cfg.get('enabled') or not cfg.get('url') or not cfg.get('token'):
            return None
        from harmony.integrations.zammad_client import ZammadClient
        return ZammadClient(cfg['url'], cfg['token'])
    except Exception:
        return None


# ── Plugin registry ───────────────────────────────────────────────────────────

def get_plugin_state(plugin_id: str) -> dict:
    """Retourne {id, enabled, settings} — créé avec enabled=0 si absent."""
    from datetime import datetime as _dt
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM plugin_registry WHERE id=?', (plugin_id,)).fetchone()
        if not r:
            now = _dt.utcnow().isoformat()
            c.execute(
                'INSERT OR IGNORE INTO plugin_registry (id, enabled, settings_json, installed_at, updated_at) VALUES (?,0,?,?,?)',
                (plugin_id, '{}', now, now)
            )
            c.commit()
            return {'id': plugin_id, 'enabled': False, 'settings': {}}
        try:
            settings = json.loads(crypto.unseal(r['settings_json']) or '{}')
        except Exception:
            settings = {}
        return {'id': r['id'], 'enabled': bool(r['enabled']), 'settings': settings}


def set_plugin_enabled(plugin_id: str, enabled: bool) -> None:
    """Active ou désactive un plugin."""
    from datetime import datetime as _dt
    now = _dt.utcnow().isoformat()
    with _lock, _conn() as c:
        c.execute(
            '''INSERT INTO plugin_registry (id, enabled, settings_json, installed_at, updated_at)
               VALUES (?,?,?,?,?)
               ON CONFLICT(id) DO UPDATE SET enabled=excluded.enabled, updated_at=excluded.updated_at''',
            (plugin_id, int(enabled), '{}', now, now)
        )
        c.commit()


def get_plugin_settings(plugin_id: str) -> dict:
    """Retourne les settings JSON du plugin."""
    with _lock, _conn() as c:
        r = c.execute('SELECT settings_json FROM plugin_registry WHERE id=?', (plugin_id,)).fetchone()
    if not r:
        return {}
    try:
        return json.loads(crypto.unseal(r['settings_json']) or '{}')
    except Exception:
        return {}


def save_plugin_settings(plugin_id: str, settings: dict) -> None:
    """Sauvegarde les settings d'un plugin."""
    from datetime import datetime as _dt
    now = _dt.utcnow().isoformat()
    settings_json = crypto.seal(json.dumps(settings))
    with _lock, _conn() as c:
        c.execute(
            '''INSERT INTO plugin_registry (id, enabled, settings_json, installed_at, updated_at)
               VALUES (?,0,?,?,?)
               ON CONFLICT(id) DO UPDATE SET settings_json=excluded.settings_json, updated_at=excluded.updated_at''',
            (plugin_id, settings_json, now, now)
        )
        c.commit()


def is_plugin_enabled(plugin_id: str) -> bool:
    """Retourne True si le plugin est activé."""
    with _lock, _conn() as c:
        r = c.execute('SELECT enabled FROM plugin_registry WHERE id=?', (plugin_id,)).fetchone()
    if not r:
        return False
    return bool(r['enabled'])


# ── Knowledge Base (RAG) ──────────────────────────────────────────────────────

def get_kb_config() -> dict:
    """Retourne la configuration KB (avec valeurs par défaut)."""
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM kb_config WHERE id=1').fetchone()
    if not r:
        return {
            'llm_provider': 'none',
            'claude_api_key': '',
            'ollama_url': 'http://localhost:11434',
            'ollama_model': 'llama3',
            'embedding_backend': 'auto',
            'last_sync_at': None,
            'tickets_indexed': 0,
        }
    return crypto.unseal_row('kb_config', r)


def save_kb_config(cfg: dict) -> None:
    """Sauvegarde la configuration KB."""
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO kb_config
              (id, llm_provider, claude_api_key, ollama_url, ollama_model,
               embedding_backend, last_sync_at, tickets_indexed)
            VALUES (1,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              llm_provider=excluded.llm_provider,
              claude_api_key=excluded.claude_api_key,
              ollama_url=excluded.ollama_url,
              ollama_model=excluded.ollama_model,
              embedding_backend=excluded.embedding_backend,
              last_sync_at=excluded.last_sync_at,
              tickets_indexed=excluded.tickets_indexed
        ''', (
            cfg.get('llm_provider', 'none'),
            crypto.seal(cfg.get('claude_api_key', '')),
            cfg.get('ollama_url', 'http://localhost:11434'),
            cfg.get('ollama_model', 'llama3'),
            cfg.get('embedding_backend', 'auto'),
            cfg.get('last_sync_at'),
            int(cfg.get('tickets_indexed', 0)),
        ))
        c.commit()


def save_kb_article(article: dict) -> None:
    """Insère ou met à jour un article KB."""
    from datetime import datetime as _dt
    now = _dt.utcnow().isoformat()
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO kb_articles
              (id, ticket_id, title, problem, solution, tags, source,
               views, helpful, created_at, updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              ticket_id=excluded.ticket_id, title=excluded.title,
              problem=excluded.problem, solution=excluded.solution,
              tags=excluded.tags, source=excluded.source,
              updated_at=excluded.updated_at
        ''', (
            article['id'],
            article.get('ticket_id', ''),
            article['title'],
            article.get('problem', ''),
            article.get('solution', ''),
            article.get('tags', ''),
            article.get('source', 'zammad'),
            int(article.get('views', 0)),
            int(article.get('helpful', 0)),
            article.get('created_at', now),
            now,
        ))
        c.commit()


def list_kb_articles(limit: int = 50) -> list:
    """Liste les articles KB, du plus récent au plus ancien."""
    with _lock, _conn() as c:
        rows = c.execute(
            'SELECT * FROM kb_articles ORDER BY created_at DESC LIMIT ?',
            (limit,)
        ).fetchall()
    return [dict(r) for r in rows]


def get_kb_article(article_id: str) -> Optional[Dict]:
    """Retourne un article KB par ID."""
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM kb_articles WHERE id=?', (article_id,)).fetchone()
    return dict(r) if r else None


def delete_kb_article(article_id: str) -> None:
    """Supprime un article KB."""
    with _lock, _conn() as c:
        c.execute('DELETE FROM kb_articles WHERE id=?', (article_id,))
        c.commit()


def increment_kb_views(article_id: str) -> None:
    """Incrémente le compteur de vues d'un article."""
    with _lock, _conn() as c:
        c.execute('UPDATE kb_articles SET views = views + 1 WHERE id=?', (article_id,))
        c.commit()


def increment_kb_helpful(article_id: str) -> None:
    """Incrémente le compteur "utile" d'un article."""
    with _lock, _conn() as c:
        c.execute('UPDATE kb_articles SET helpful = helpful + 1 WHERE id=?', (article_id,))
        c.commit()


def save_kb_embedding(id: str, content: str, embedding_bytes: Optional[bytes],
                      source: str, metadata: dict) -> None:
    """Insère ou met à jour un embedding KB."""
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO kb_embeddings (id, content, embedding, source, metadata_json)
            VALUES (?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              content=excluded.content, embedding=excluded.embedding,
              source=excluded.source, metadata_json=excluded.metadata_json
        ''', (id, content, embedding_bytes, source, json.dumps(metadata)))
        c.commit()


def list_kb_embeddings() -> list:
    """Retourne tous les embeddings KB : [{id, content, embedding (bytes), metadata_json}]."""
    with _lock, _conn() as c:
        rows = c.execute('SELECT id, content, embedding, source, metadata_json FROM kb_embeddings').fetchall()
    result = []
    for r in rows:
        d = dict(r)
        try:
            d['metadata'] = json.loads(d.get('metadata_json') or '{}')
        except Exception:
            d['metadata'] = {}
        result.append(d)
    return result


def delete_kb_embeddings(source: Optional[str] = None) -> None:
    """Supprime les embeddings, optionnellement filtrés par source."""
    with _lock, _conn() as c:
        if source:
            c.execute('DELETE FROM kb_embeddings WHERE source=?', (source,))
        else:
            c.execute('DELETE FROM kb_embeddings')
        c.commit()


# ── Change Freeze ─────────────────────────────────────────────────────────────

def save_change_freeze(freeze: dict) -> None:
    """Insère ou met à jour un gel des changements."""
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO change_freeze (id, title, start_dt, end_dt, reason, severity, created_by, created_at)
            VALUES (?,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              title=excluded.title, start_dt=excluded.start_dt, end_dt=excluded.end_dt,
              reason=excluded.reason, severity=excluded.severity
        ''', (
            freeze['id'], freeze['title'], freeze['start_dt'], freeze['end_dt'],
            freeze.get('reason', ''), freeze.get('severity', 'soft'),
            freeze.get('created_by', 'admin'), freeze.get('created_at', ''),
        ))
        c.commit()


def list_change_freezes() -> list:
    """Retourne tous les gels des changements."""
    with _lock, _conn() as c:
        rows = c.execute('SELECT * FROM change_freeze ORDER BY start_dt DESC').fetchall()
    return [dict(r) for r in rows]


def get_active_freeze() -> Optional[Dict]:
    """Retourne le gel actif maintenant (start_dt <= now <= end_dt), ou None."""
    from datetime import datetime as _dt
    now = _dt.utcnow().strftime('%Y-%m-%dT%H:%M')
    with _lock, _conn() as c:
        r = c.execute(
            "SELECT * FROM change_freeze WHERE start_dt <= ? AND end_dt >= ? ORDER BY severity = 'hard' DESC LIMIT 1",
            (now, now)
        ).fetchone()
    return dict(r) if r else None


def delete_change_freeze(freeze_id: str) -> None:
    """Supprime un gel des changements."""
    with _lock, _conn() as c:
        c.execute('DELETE FROM change_freeze WHERE id=?', (freeze_id,))
        c.commit()


# ── OIDC config ───────────────────────────────────────────────────────────────

def get_oidc_config() -> dict:
    """Retourne la configuration OIDC."""
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM oidc_config WHERE id=1').fetchone()
    if not r:
        return {
            'enabled': 0, 'provider_name': 'custom',
            'client_id': '', 'client_secret': '', 'discovery_url': '',
            'redirect_uri': '',
            'button_label': 'Se connecter avec SSO', 'allowed_emails': '',
        }
    return crypto.unseal_row('oidc_config', r)


def save_oidc_config(cfg: dict) -> None:
    """Sauvegarde la configuration OIDC."""
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO oidc_config
              (id, enabled, provider_name, client_id, client_secret, discovery_url, redirect_uri, button_label,
               allowed_emails)
            VALUES (1,?,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              enabled=excluded.enabled, provider_name=excluded.provider_name,
              client_id=excluded.client_id, client_secret=excluded.client_secret,
              discovery_url=excluded.discovery_url, redirect_uri=excluded.redirect_uri,
              button_label=excluded.button_label, allowed_emails=excluded.allowed_emails
        ''', (
            int(cfg.get('enabled', 0)),
            cfg.get('provider_name', 'custom'),
            cfg.get('client_id', ''),
            crypto.seal(cfg.get('client_secret', '')),
            cfg.get('discovery_url', ''),
            cfg.get('redirect_uri', ''),
            cfg.get('button_label', 'Se connecter avec SSO'),
            cfg.get('allowed_emails', ''),
        ))
        c.commit()


# ── CRUD clients ──────────────────────────────────────────────────────────────

def list_clients() -> List[Dict]:
    with _lock, _conn() as c:
        rows = c.execute('SELECT * FROM clients ORDER BY name').fetchall()
    return [dict(r) for r in rows]


def get_client(client_id: str) -> Optional[Dict]:
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM clients WHERE id=?', (client_id,)).fetchone()
    return dict(r) if r else None


def save_client(client: Dict):
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO clients (id, name, company, email, phone, address, notes, color, created_at, updated_at)
            VALUES (?,?,?,?,?,?,?,?,datetime('now'),datetime('now'))
            ON CONFLICT(id) DO UPDATE SET
              name=excluded.name, company=excluded.company, email=excluded.email,
              phone=excluded.phone, address=excluded.address, notes=excluded.notes,
              color=excluded.color, updated_at=datetime('now')
        ''', (
            client['id'], client['name'], client.get('company', ''),
            client.get('email', ''), client.get('phone', ''),
            client.get('address', ''), client.get('notes', ''),
            client.get('color', '#6366f1'),
        ))
        c.commit()


def delete_client(client_id: str):
    with _lock, _conn() as c:
        c.execute('DELETE FROM client_resources WHERE client_id=?', (client_id,))
        c.execute('DELETE FROM clients WHERE id=?', (client_id,))
        c.commit()


def get_client_resources(client_id: str) -> List[Dict]:
    with _lock, _conn() as c:
        rows = c.execute(
            'SELECT * FROM client_resources WHERE client_id=? ORDER BY created_at',
            (client_id,)
        ).fetchall()
    return [dict(r) for r in rows]


def assign_resource_to_client(resource: Dict):
    with _lock, _conn() as c:
        c.execute('''
            INSERT OR REPLACE INTO client_resources
              (id, client_id, cluster_id, node, vmid, vmtype, vm_name, created_at)
            VALUES (?,?,?,?,?,?,?,datetime('now'))
        ''', (
            resource['id'], resource['client_id'], resource['cluster_id'],
            resource['node'], int(resource['vmid']),
            resource.get('vmtype', 'qemu'), resource.get('vm_name', ''),
        ))
        c.commit()


def unassign_resource(resource_id: str):
    with _lock, _conn() as c:
        c.execute('DELETE FROM client_resources WHERE id=?', (resource_id,))
        c.commit()


def get_vm_client(cluster_id: str, vmid: int) -> Optional[Dict]:
    """Retourne le client associé à une VM, ou None."""
    with _lock, _conn() as c:
        r = c.execute('''
            SELECT cr.*, cl.name as client_name, cl.color as client_color
            FROM client_resources cr
            JOIN clients cl ON cr.client_id = cl.id
            WHERE cr.cluster_id=? AND cr.vmid=?
        ''', (cluster_id, vmid)).fetchone()
    return dict(r) if r else None


# ── CRUD client credentials (portail client) ──────────────────────────────────

def get_client_user(client_id: str) -> Optional[Dict]:
    """Retourne l'utilisateur portail associé à un client."""
    with _lock, _conn() as c:
        r = c.execute(
            "SELECT * FROM harmony_users WHERE client_id=? AND role='client'",
            (client_id,)
        ).fetchone()
    return dict(r) if r else None


def upsert_client_credentials(client_id: str, username: str, password_hash: str):
    """Crée ou met à jour les credentials du portail d'un client."""
    import uuid
    with _lock, _conn() as c:
        existing = c.execute(
            "SELECT id FROM harmony_users WHERE client_id=?", (client_id,)
        ).fetchone()
        if existing:
            c.execute(
                "UPDATE harmony_users SET username=?, password_hash=? WHERE client_id=?",
                (username, password_hash, client_id)
            )
        else:
            c.execute(
                "INSERT INTO harmony_users (id, username, password_hash, role, client_id) VALUES (?,?,?,'client',?)",
                (str(uuid.uuid4()), username, password_hash, client_id)
            )
        c.commit()


def delete_client_credentials(client_id: str):
    """Supprime les credentials portail d'un client."""
    with _lock, _conn() as c:
        c.execute("DELETE FROM harmony_users WHERE client_id=?", (client_id,))
        c.commit()


# ── CRUD rapports planifiés ───────────────────────────────────────────────────

def list_report_configs(client_id: str = None) -> List[Dict]:
    with _lock, _conn() as c:
        if client_id:
            rows = c.execute('SELECT * FROM client_report_configs WHERE client_id=? ORDER BY created_at', (client_id,)).fetchall()
        else:
            rows = c.execute('SELECT * FROM client_report_configs ORDER BY created_at').fetchall()
    return [dict(r) for r in rows]


def get_report_config(config_id: str) -> Optional[Dict]:
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM client_report_configs WHERE id=?', (config_id,)).fetchone()
    return dict(r) if r else None


def save_report_config(cfg: Dict):
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO client_report_configs
              (id, client_id, name, frequency, send_email, email, include_vms, include_costs, enabled, created_at)
            VALUES (?,?,?,?,?,?,?,?,?,datetime('now'))
            ON CONFLICT(id) DO UPDATE SET
              name=excluded.name, frequency=excluded.frequency,
              send_email=excluded.send_email, email=excluded.email,
              include_vms=excluded.include_vms, include_costs=excluded.include_costs,
              enabled=excluded.enabled
        ''', (
            cfg['id'], cfg['client_id'], cfg['name'],
            cfg.get('frequency', 'monthly'),
            int(cfg.get('send_email', False)),
            cfg.get('email', ''),
            int(cfg.get('include_vms', True)),
            int(cfg.get('include_costs', True)),
            int(cfg.get('enabled', True)),
        ))
        c.commit()


def delete_report_config(config_id: str):
    with _lock, _conn() as c:
        c.execute('DELETE FROM client_report_history WHERE config_id=?', (config_id,))
        c.execute('DELETE FROM client_report_configs WHERE id=?', (config_id,))
        c.commit()


def update_report_last_run(config_id: str, ts: str):
    with _lock, _conn() as c:
        c.execute('UPDATE client_report_configs SET last_run=? WHERE id=?', (ts, config_id))
        c.commit()


def save_report_history(entry: Dict):
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO client_report_history
              (id, config_id, client_id, client_name, generated_at, format, content, sent_email)
            VALUES (?,?,?,?,?,?,?,?)
        ''', (
            entry['id'], entry['config_id'], entry['client_id'], entry['client_name'],
            entry['generated_at'], entry.get('format', 'html'),
            entry['content'], int(entry.get('sent_email', False)),
        ))
        c.commit()


def list_report_history(client_id: str = None, config_id: str = None, limit: int = 20) -> List[Dict]:
    with _lock, _conn() as c:
        if client_id:
            rows = c.execute(
                'SELECT id, config_id, client_id, client_name, generated_at, format, sent_email FROM client_report_history WHERE client_id=? ORDER BY generated_at DESC LIMIT ?',
                (client_id, limit)
            ).fetchall()
        elif config_id:
            rows = c.execute(
                'SELECT id, config_id, client_id, client_name, generated_at, format, sent_email FROM client_report_history WHERE config_id=? ORDER BY generated_at DESC LIMIT ?',
                (config_id, limit)
            ).fetchall()
        else:
            rows = c.execute(
                'SELECT id, config_id, client_id, client_name, generated_at, format, sent_email FROM client_report_history ORDER BY generated_at DESC LIMIT ?',
                (limit,)
            ).fetchall()
    return [dict(r) for r in rows]


def get_report_content(report_id: str) -> Optional[str]:
    with _lock, _conn() as c:
        r = c.execute('SELECT content, format FROM client_report_history WHERE id=?', (report_id,)).fetchone()
    return dict(r) if r else None


# ── SMTP config ───────────────────────────────────────────────────────────────

def get_smtp_config() -> Dict:
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM smtp_config WHERE id=1').fetchone()
    return crypto.unseal_row('smtp_config', r) if r else {'host': '', 'port': 587, 'username': '', 'password': '', 'use_tls': 1, 'from_addr': ''}


def save_smtp_config(cfg: Dict):
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO smtp_config (id, host, port, username, password, use_tls, from_addr)
            VALUES (1,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              host=excluded.host, port=excluded.port, username=excluded.username,
              password=excluded.password, use_tls=excluded.use_tls, from_addr=excluded.from_addr
        ''', (
            cfg.get('host', ''), int(cfg.get('port', 587)),
            cfg.get('username', ''), crypto.seal(cfg.get('password', '')),
            int(cfg.get('use_tls', True)), cfg.get('from_addr', ''),
        ))
        c.commit()


# ── Notes / commentaires par VM ───────────────────────────────────────────────

def list_vm_notes(cluster_id: str, vmid: int) -> List[Dict]:
    with _lock, _conn() as c:
        rows = c.execute(
            'SELECT * FROM vm_notes WHERE cluster_id=? AND vmid=? ORDER BY created_at ASC',
            (cluster_id, vmid)
        ).fetchall()
    return [dict(r) for r in rows]


def add_vm_note(note: Dict) -> Dict:
    import uuid
    note_id = str(uuid.uuid4())
    with _lock, _conn() as c:
        c.execute(
            'INSERT INTO vm_notes (id, cluster_id, vmid, author, body) VALUES (?,?,?,?,?)',
            (note_id, note['cluster_id'], note['vmid'], note['author'], note['body'])
        )
        c.commit()
        r = c.execute('SELECT * FROM vm_notes WHERE id=?', (note_id,)).fetchone()
    return dict(r)


def delete_vm_note(note_id: str):
    with _lock, _conn() as c:
        c.execute('DELETE FROM vm_notes WHERE id=?', (note_id,))
        c.commit()


# ── Disponibilité des VM ─────────────────────────────────────────────────────

def record_availability(cluster_id: str, states: list, now: float, max_gap: float):
    """states : [(vmid, nom, en marche)]. Prolonge la période en cours de chaque VM, ou en ouvre une."""
    with _lock, _conn() as c:
        last = {r['vmid']: r for r in c.execute(
            'SELECT * FROM availability WHERE id IN '
            '(SELECT MAX(id) FROM availability WHERE cluster_id=? GROUP BY vmid)', (cluster_id,))}
        for vmid, name, up in states:
            p = last.get(vmid)
            if p and 0 < p['ended'] - now <= max_gap:  # l'horloge a un peu reculé
                continue
            follows = p is not None and 0 <= now - p['ended'] <= max_gap
            if follows:
                c.execute('UPDATE availability SET ended=?, vm_name=? WHERE id=?', (now, name, p['id']))
            if not follows or bool(p['up']) != up:
                c.execute('INSERT INTO availability (cluster_id, vmid, vm_name, up, started, ended)'
                          ' VALUES (?,?,?,?,?,?)', (cluster_id, vmid, name, int(up), now, now))
        c.commit()


def load_availability(cluster_id: str, since: float) -> List[Dict]:
    with _lock, _conn() as c:
        return [dict(r) for r in c.execute(
            "SELECT * FROM availability WHERE (cluster_id=? OR ?='') AND ended > ? ORDER BY id",
            (cluster_id, cluster_id, since))]


def purge_availability(before: float):
    with _lock, _conn() as c:
        c.execute('DELETE FROM availability WHERE ended < ?', (before,))
        c.commit()


# ── SSL Certificates ──────────────────────────────────────────────────────────

def list_ssl_certs() -> List[Dict]:
    with _lock, _conn() as c:
        rows = c.execute('SELECT * FROM ssl_certificates ORDER BY expires_at ASC').fetchall()
    return [dict(r) for r in rows]

def get_ssl_cert(cert_id: str) -> Optional[Dict]:
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM ssl_certificates WHERE id=?', (cert_id,)).fetchone()
    return dict(r) if r else None

def save_ssl_cert(cert: Dict) -> Dict:
    import uuid
    cid = cert.get('id') or str(uuid.uuid4())
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO ssl_certificates (id,name,domain,cluster_id,vmid,vm_name,issuer,expires_at,auto_renew,notes)
            VALUES (?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              name=excluded.name, domain=excluded.domain, cluster_id=excluded.cluster_id,
              vmid=excluded.vmid, vm_name=excluded.vm_name, issuer=excluded.issuer,
              expires_at=excluded.expires_at, auto_renew=excluded.auto_renew, notes=excluded.notes
        ''', (cid, cert.get('name',''), cert.get('domain',''), cert.get('cluster_id',''),
              int(cert.get('vmid',0)), cert.get('vm_name',''), cert.get('issuer',''),
              cert.get('expires_at',''), int(cert.get('auto_renew',0)), cert.get('notes','')))
        c.commit()
        r = c.execute('SELECT * FROM ssl_certificates WHERE id=?', (cid,)).fetchone()
    return dict(r)

def delete_ssl_cert(cert_id: str):
    with _lock, _conn() as c:
        c.execute('DELETE FROM ssl_certificates WHERE id=?', (cert_id,))
        c.commit()


# ── Config snapshots ──────────────────────────────────────────────────────────

def save_config_snapshot(cluster_id: str, vmid: int, vm_name: str, config: dict, label: str = 'auto') -> Dict:
    import uuid
    sid = str(uuid.uuid4())
    with _lock, _conn() as c:
        c.execute('INSERT INTO config_snapshots (id,cluster_id,vmid,vm_name,config,label) VALUES (?,?,?,?,?,?)',
                  (sid, cluster_id, vmid, vm_name, json.dumps(config), label))
        c.commit()
        r = c.execute('SELECT * FROM config_snapshots WHERE id=?', (sid,)).fetchone()
    return dict(r)

def list_config_snapshots(cluster_id: str, vmid: int) -> List[Dict]:
    with _lock, _conn() as c:
        rows = c.execute('SELECT * FROM config_snapshots WHERE cluster_id=? AND vmid=? ORDER BY snapped_at DESC', (cluster_id, vmid)).fetchall()
    return [dict(r) for r in rows]

def list_all_snapshots_latest() -> List[Dict]:
    """Retourne le dernier snapshot de chaque VM."""
    with _lock, _conn() as c:
        rows = c.execute('''
            SELECT s.* FROM config_snapshots s
            INNER JOIN (
                SELECT cluster_id, vmid, MAX(snapped_at) as ms
                FROM config_snapshots GROUP BY cluster_id, vmid
            ) m ON s.cluster_id=m.cluster_id AND s.vmid=m.vmid AND s.snapped_at=m.ms
        ''').fetchall()
    return [dict(r) for r in rows]

def delete_config_snapshot(snap_id: str):
    with _lock, _conn() as c:
        c.execute('DELETE FROM config_snapshots WHERE id=?', (snap_id,))
        c.commit()


# ── SSH Key Inventory ─────────────────────────────────────────────────────────

def list_ssh_keys() -> List[Dict]:
    with _lock, _conn() as c:
        rows = c.execute('SELECT * FROM ssh_keys ORDER BY created_at DESC').fetchall()
    return [dict(r) for r in rows]

def save_ssh_key(key: Dict) -> Dict:
    import uuid
    kid = key.get('id') or str(uuid.uuid4())
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO ssh_keys (id,name,fingerprint,public_key,cluster_id,vmid,vm_name,username,notes)
            VALUES (?,?,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              name=excluded.name, fingerprint=excluded.fingerprint, public_key=excluded.public_key,
              cluster_id=excluded.cluster_id, vmid=excluded.vmid, vm_name=excluded.vm_name,
              username=excluded.username, notes=excluded.notes
        ''', (kid, key.get('name',''), key.get('fingerprint',''), key.get('public_key',''),
              key.get('cluster_id',''), int(key.get('vmid',0)), key.get('vm_name',''),
              key.get('username','root'), key.get('notes','')))
        c.commit()
        r = c.execute('SELECT * FROM ssh_keys WHERE id=?', (kid,)).fetchone()
    return dict(r)

def delete_ssh_key(key_id: str):
    with _lock, _conn() as c:
        c.execute('DELETE FROM ssh_keys WHERE id=?', (key_id,))
        c.commit()


# ── Runbooks ──────────────────────────────────────────────────────────────────

def list_runbooks() -> List[Dict]:
    with _lock, _conn() as c:
        rows = c.execute('SELECT * FROM runbooks ORDER BY updated_at DESC').fetchall()
    return [dict(r) for r in rows]

def get_runbook(rb_id: str) -> Optional[Dict]:
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM runbooks WHERE id=?', (rb_id,)).fetchone()
    return dict(r) if r else None

def save_runbook(rb: Dict) -> Dict:
    import uuid
    rid = rb.get('id') or str(uuid.uuid4())
    now = __import__('datetime').datetime.utcnow().isoformat()
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO runbooks (id,title,description,category,content,tags,updated_at)
            VALUES (?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              title=excluded.title, description=excluded.description, category=excluded.category,
              content=excluded.content, tags=excluded.tags, updated_at=excluded.updated_at
        ''', (rid, rb.get('title',''), rb.get('description',''), rb.get('category','general'),
              rb.get('content',''), rb.get('tags',''), now))
        c.commit()
        r = c.execute('SELECT * FROM runbooks WHERE id=?', (rid,)).fetchone()
    return dict(r)

def delete_runbook(rb_id: str):
    with _lock, _conn() as c:
        c.execute('DELETE FROM runbooks WHERE id=?', (rb_id,))
        c.commit()


# ── DR Plans ──────────────────────────────────────────────────────────────────

def _dr_plan(r) -> Dict:
    return {**dict(r), 'test_details': json.loads(r['test_details'])}


def list_dr_plans() -> List[Dict]:
    with _lock, _conn() as c:
        return [_dr_plan(r) for r in c.execute('SELECT * FROM dr_plans ORDER BY created_at DESC, rowid DESC')]


def get_dr_plan(plan_id: str) -> Optional[Dict]:
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM dr_plans WHERE id=?', (plan_id,)).fetchone()
    return _dr_plan(r) if r else None


def create_dr_plan(plan_id: str, plan: Dict) -> Dict:
    with _lock, _conn() as c:
        c.execute('INSERT INTO dr_plans (id, name) VALUES (?, ?)', (plan_id, plan['name']))
        c.commit()
    return update_dr_plan(plan_id, plan)


def update_dr_plan(plan_id: str, fields: Dict) -> Dict:
    with _lock, _conn() as c:
        c.execute(f"UPDATE dr_plans SET {', '.join(f'{k}=?' for k in fields)} WHERE id=?",
                  [*fields.values(), plan_id])
        c.commit()
    return get_dr_plan(plan_id)


def save_dr_check(plan_id: str, results: list) -> Dict:
    return update_dr_plan(plan_id, {
        'last_tested': datetime.now(timezone.utc).isoformat(),
        'test_result': 'pass' if all(r['ok'] for r in results) else 'fail',
        'test_details': json.dumps(results),
    })


def delete_dr_plan(plan_id: str):
    with _lock, _conn() as c:
        c.execute('DELETE FROM dr_plans WHERE id=?', (plan_id,))
        c.commit()


# ── Patch status ──────────────────────────────────────────────────────────────

def get_patch_status(cluster_id: str, node: str) -> Optional[Dict]:
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM patch_status WHERE cluster_id=? AND node=?', (cluster_id, node)).fetchone()
    return dict(r) if r else None

def save_patch_status(cluster_id: str, node: str, packages: list):
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO patch_status (cluster_id,node,packages,scanned_at)
            VALUES (?,?,?,datetime('now'))
            ON CONFLICT(cluster_id,node) DO UPDATE SET packages=excluded.packages, scanned_at=excluded.scanned_at
        ''', (cluster_id, node, json.dumps(packages)))
        c.commit()

def list_patch_status(cluster_id: str) -> List[Dict]:
    with _lock, _conn() as c:
        rows = c.execute('SELECT * FROM patch_status WHERE cluster_id=? ORDER BY node', (cluster_id,)).fetchall()
    return [dict(r) for r in rows]


# ── CRUD alert_rules_cfg (règles d'alerte configurables) ──────────────────────
# Préfixe `_cfg` pour ne pas masquer save_alert_rule/load_alert_rules/delete_alert_rule
# (déjà définis plus haut pour la table `alert_rules` utilisée par l'évaluateur de fond).

def list_alert_rules_cfg() -> List[Dict]:
    with _lock, _conn() as c:
        rows = c.execute('SELECT * FROM alert_rules_cfg ORDER BY created_at').fetchall()
    return [dict(r) for r in rows]

def get_alert_rule_cfg(rule_id: str) -> Optional[Dict]:
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM alert_rules_cfg WHERE id=?', (rule_id,)).fetchone()
    return dict(r) if r else None

def save_alert_rule_cfg(data: Dict) -> Dict:
    import uuid
    rid = data.get('id') or str(uuid.uuid4())
    with _lock, _conn() as c:
        c.execute('''
            INSERT INTO alert_rules_cfg (id,name,metric,operator,threshold,scope,target,cluster_id,enabled,created_at)
            VALUES (?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET
              name=excluded.name, metric=excluded.metric, operator=excluded.operator,
              threshold=excluded.threshold, scope=excluded.scope, target=excluded.target,
              cluster_id=excluded.cluster_id, enabled=excluded.enabled
        ''', (rid, data.get('name',''), data.get('metric','cpu'),
              data.get('operator','gt'), float(data.get('threshold',0)),
              data.get('scope','vm'), data.get('target',''),
              data.get('cluster_id',''), int(data.get('enabled',1)),
              data.get('created_at') or __import__('datetime').datetime.utcnow().isoformat()))
        c.commit()
        r = c.execute('SELECT * FROM alert_rules_cfg WHERE id=?', (rid,)).fetchone()
    return dict(r)

def delete_alert_rule_cfg(rule_id: str):
    with _lock, _conn() as c:
        c.execute('DELETE FROM alert_rules_cfg WHERE id=?', (rule_id,))
        c.commit()


# ── CMDB et journal des changements ───────────────────────────────────────────

def _replace(table: str, row: dict):
    names = list(row)
    with _lock, _conn() as c:
        c.execute(f"INSERT OR REPLACE INTO {table} ({', '.join(names)}) VALUES ({', '.join('?' * len(names))})",
                  [row[n] for n in names])
        c.commit()


def _delete(table: str, row_id: str) -> bool:
    with _lock, _conn() as c:
        found = c.execute(f'DELETE FROM {table} WHERE id=?', (row_id,)).rowcount > 0
        c.commit()
    return found


def list_cmdb_entries() -> List[Dict]:
    with _lock, _conn() as c:
        return [dict(r) for r in c.execute('SELECT * FROM cmdb_entries ORDER BY vm_name COLLATE NOCASE')]


def get_cmdb_entry(entry_id: str) -> Optional[Dict]:
    with _lock, _conn() as c:
        r = c.execute('SELECT * FROM cmdb_entries WHERE id=?', (entry_id,)).fetchone()
    return dict(r) if r else None


def save_cmdb_entry(entry: dict):
    _replace('cmdb_entries', entry)


def delete_cmdb_entry(entry_id: str) -> bool:
    return _delete('cmdb_entries', entry_id)


def list_changes() -> List[Dict]:
    """Du plus récent au plus ancien."""
    with _lock, _conn() as c:
        return [dict(r) for r in c.execute('SELECT * FROM change_log ORDER BY ts DESC, rowid DESC')]


def save_change(change: dict):
    _replace('change_log', change)


def delete_change(change_id: str) -> bool:
    return _delete('change_log', change_id)
