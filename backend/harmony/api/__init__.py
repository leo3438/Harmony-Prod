"""Enregistre toutes les routes de l'API, rangées par thème comme les pages."""
from flask import Flask

from .machines import (
    migration, actions, snapshots, tasks, console, clone, rrd, vmconfig, disks, tags,
    provision, pools, crossmigration, cloudinit, bulk, live_migration, discovery, vm_notes,
)
from .nodes import (
    nodes, schedules, capacity, gpu, node_health, kubernetes, logstream, maintenance,
    rolling_update, patch_manager, config_drift, hw_health, log_aggregation, systemd_services,
    process_monitor, package_inventory, unix_users, cron_manager,
)
from .backups import (
    backups, storage, ceph, zfs, backup_history, timeline, backup_calendar, dr_plans,
    restore_wizard, backup_verify,
)
from .network import (
    firewall, networks, sdn_manager, ipam, pfsense, wireguard, ssl_certs, ssh_key_inventory,
    port_scanner,
)
from .access import users, audit, auth, apikeys, trust, credentials, change_freeze
from .monitoring import (
    alerts, event_webhooks, notifications, sla, runbooks, alert_rules, cmdb, change_log,
)
from .automation import (
    reports, ansible, plugins, postinstall, zammad, knowledge_base, terraform, vm_yaml,
    assistant, sysadmin_report,
)
from .clients import costs, clients, portal, client_reports
from . import clusters

# terminal et ws_metrics sont branchés à part, par init_*(app) dans app.py (flask-sock)
BLUEPRINTS = [
    # Clusters
    clusters.bp,
    # Machines
    migration.bp,
    actions.bp,
    snapshots.bp,
    tasks.bp,
    console.bp,
    clone.bp,
    rrd.bp,
    vmconfig.bp,
    disks.bp,
    tags.bp,
    provision.bp,
    pools.bp,
    crossmigration.bp,
    cloudinit.cloudinit_bp,
    bulk.bp,
    live_migration.bp,
    discovery.bp,
    vm_notes.bp,
    # Nœuds
    nodes.bp,
    schedules.bp,
    capacity.capacity_bp,
    gpu.bp,
    node_health.bp,
    kubernetes.bp,
    logstream.bp,
    maintenance.bp,
    rolling_update.bp,
    patch_manager.bp,
    config_drift.bp,
    hw_health.bp,
    log_aggregation.bp,
    systemd_services.bp,
    process_monitor.bp,
    package_inventory.bp,
    unix_users.bp,
    cron_manager.bp,
    # Sauvegardes et stockage
    backups.bp,
    storage.bp,
    ceph.ceph_bp,
    zfs.zfs_bp,
    backup_history.bp,
    timeline.bp,
    backup_calendar.bp,
    dr_plans.bp,
    restore_wizard.bp,
    backup_verify.bp,
    # Réseau
    firewall.bp,
    networks.bp,
    sdn_manager.bp,
    ipam.bp,
    pfsense.bp,
    wireguard.bp,
    ssl_certs.bp,
    ssh_key_inventory.bp,
    port_scanner.bp,
    # Comptes et accès
    users.bp,
    audit.bp,
    auth.bp,
    apikeys.bp,
    trust.bp,
    credentials.bp,
    change_freeze.bp,
    # Alertes et suivi
    alerts.bp,
    event_webhooks.event_webhooks_bp,
    notifications.bp,
    sla.bp,
    runbooks.bp,
    alert_rules.bp,
    cmdb.bp,
    change_log.bp,
    # Automatisation et intégrations
    reports.bp,
    reports.global_bp,
    ansible.bp,
    plugins.marketplace_bp,
    postinstall.bp,
    zammad.bp,
    knowledge_base.bp,
    terraform.bp,
    vm_yaml.bp,
    assistant.bp,
    sysadmin_report.bp,
    # Clients
    costs.bp,
    clients.bp,
    portal.creds_bp,
    portal.portal_bp,
    client_reports.bp,
    client_reports.smtp_bp,
]


def register_blueprints(app: Flask):
    for bp in BLUEPRINTS:
        app.register_blueprint(bp)
