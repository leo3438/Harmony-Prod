from flask import Flask
from .clusters        import bp as clusters_bp
from .nodes           import bp as nodes_bp
from .migration       import bp as migration_bp
from .metrics         import bp as metrics_bp
from .actions         import bp as actions_bp
from .snapshots       import bp as snapshots_bp
from .backups         import bp as backups_bp
from .alerts          import bp as alerts_bp
from .storage         import bp as storage_bp
from .tasks           import bp as tasks_bp
from .console         import bp as console_bp
from .clone           import bp as clone_bp
from .rrd             import bp as rrd_bp
from .vmconfig        import bp as vmconfig_bp
from .firewall        import bp as firewall_bp
from .users           import bp as users_bp
from .schedules       import bp as schedules_bp
from .audit           import bp as audit_bp
from .disks           import bp as disks_bp
from .tags            import bp as tags_bp
from .auth            import bp as auth_bp
from .provision       import bp as provision_bp
from .networks        import bp as networks_bp
from .backup_policies import bp as backup_policies_bp
from .pools           import bp as pools_bp
from .templates       import bp as templates_bp
from .crossmigration  import bp as crossmigration_bp
from .cloudinit       import cloudinit_bp
from .ceph            import ceph_bp
from .zfs             import zfs_bp
from .event_webhooks  import event_webhooks_bp
from .capacity        import capacity_bp
from .bulk            import bp as bulk_bp
from .backup_history  import bp as backup_history_bp
from .live_migration  import bp as live_migration_bp
from .sdn_manager     import bp as sdn_manager_bp
from .gpu             import bp as gpu_bp
from .reports         import bp as reports_bp, global_bp as reports_global_bp
from .ansible_api     import bp as ansible_bp
from .plugins_api     import marketplace_bp
from .search          import bp as search_bp
from .widgets         import bp as widgets_bp
from .node_health     import bp as node_health_bp
from .notifications   import bp as notifications_bp
from .kubernetes      import bp as kubernetes_bp
from .ipam            import bp as ipam_bp
from .costs           import bp as costs_bp
from .apikeys         import bp as apikeys_bp
from .logstream       import bp as logstream_bp
from .vm_schedules    import bp as vm_schedules_bp
from .postinstall     import bp as postinstall_bp
from .discovery       import bp as discovery_bp
from .pfsense         import bp as pfsense_bp
from .credentials     import bp as credentials_bp
from .maintenance     import bp as maintenance_bp
from .wireguard       import bp as wireguard_bp
from .zammad          import bp as zammad_bp
from .knowledge_base  import bp as kb_bp
from .health_score    import bp as health_score_bp
from .timeline        import bp as timeline_bp
from .backup_calendar import bp as backup_calendar_bp
from .change_freeze   import bp as change_freeze_bp
from .terraform       import bp as terraform_bp
from .vm_yaml         import bp as vm_yaml_bp
from .assistant       import bp as assistant_bp
from .rolling_update  import bp as rolling_update_bp
from .vm_notes          import bp as vm_notes_bp
from .sla               import bp as sla_bp
from .patch_manager     import bp as patch_manager_bp
from .ssl_certs         import bp as ssl_certs_bp
from .config_drift      import bp as config_drift_bp
from .ssh_key_inventory import bp as ssh_key_inventory_bp
from .runbooks_api      import bp as runbooks_bp
from .dr_plans          import bp as dr_plans_bp
from .hw_health         import bp as hw_health_bp
from .restore_wizard    import bp as restore_wizard_bp
from .log_aggregation   import bp as log_aggregation_bp
from .sysadmin_report   import bp as sysadmin_report_bp
from .health_deps       import bp as health_deps_bp
from .alert_rules       import bp as alert_rules_bp
from .systemd_services  import bp as systemd_bp
from .process_monitor   import bp as processes_bp
from .package_inventory import bp as packages_bp
from .unix_users        import bp as unix_users_bp
from .cron_manager      import bp as cron_manager_bp
from .port_scanner      import bp as port_scanner_bp
from .backup_verify     import bp as backup_verify_bp
from .cmdb              import bp as cmdb_bp
from .change_log        import bp as change_log_bp
from .clients           import bp as clients_bp
from .portal          import creds_bp as client_creds_bp, portal_bp
from .client_reports  import bp as client_reports_bp, smtp_bp


def register_blueprints(app: Flask):
    app.register_blueprint(clusters_bp)
    app.register_blueprint(nodes_bp)
    app.register_blueprint(migration_bp)
    app.register_blueprint(metrics_bp)
    app.register_blueprint(actions_bp)
    app.register_blueprint(snapshots_bp)
    app.register_blueprint(backups_bp)
    app.register_blueprint(alerts_bp)
    app.register_blueprint(storage_bp)
    app.register_blueprint(tasks_bp)
    app.register_blueprint(console_bp)
    app.register_blueprint(clone_bp)
    app.register_blueprint(rrd_bp)
    app.register_blueprint(vmconfig_bp)
    app.register_blueprint(firewall_bp)
    app.register_blueprint(users_bp)
    app.register_blueprint(schedules_bp)
    app.register_blueprint(audit_bp)
    app.register_blueprint(disks_bp)
    app.register_blueprint(tags_bp)
    app.register_blueprint(auth_bp)
    # Nouveaux blueprints
    app.register_blueprint(provision_bp)
    app.register_blueprint(networks_bp)
    app.register_blueprint(backup_policies_bp)
    app.register_blueprint(pools_bp)
    app.register_blueprint(templates_bp)
    app.register_blueprint(crossmigration_bp)
    app.register_blueprint(cloudinit_bp)
    app.register_blueprint(ceph_bp)
    app.register_blueprint(zfs_bp)
    app.register_blueprint(event_webhooks_bp)
    app.register_blueprint(capacity_bp)
    # Blueprints phase 2
    app.register_blueprint(bulk_bp)
    app.register_blueprint(backup_history_bp)
    app.register_blueprint(live_migration_bp)
    app.register_blueprint(sdn_manager_bp)
    app.register_blueprint(gpu_bp)
    app.register_blueprint(reports_bp)
    app.register_blueprint(reports_global_bp)
    app.register_blueprint(ansible_bp)
    app.register_blueprint(marketplace_bp)
    # Phase 3 blueprints
    app.register_blueprint(search_bp)
    app.register_blueprint(widgets_bp)
    app.register_blueprint(node_health_bp)
    app.register_blueprint(notifications_bp)
    app.register_blueprint(kubernetes_bp)
    app.register_blueprint(ipam_bp)
    app.register_blueprint(costs_bp)
    app.register_blueprint(apikeys_bp)
    app.register_blueprint(logstream_bp)
    app.register_blueprint(vm_schedules_bp)
    # Phase 4 blueprints
    app.register_blueprint(postinstall_bp)
    app.register_blueprint(discovery_bp)
    app.register_blueprint(pfsense_bp)
    # Phase 5 blueprints
    app.register_blueprint(credentials_bp)
    app.register_blueprint(maintenance_bp)
    app.register_blueprint(wireguard_bp)
    app.register_blueprint(zammad_bp)
    # Knowledge Base (RAG)
    app.register_blueprint(kb_bp)
    # Phase 6 blueprints
    app.register_blueprint(health_score_bp)
    app.register_blueprint(timeline_bp)
    app.register_blueprint(backup_calendar_bp)
    # Phase 7 blueprints
    app.register_blueprint(change_freeze_bp)
    app.register_blueprint(terraform_bp)
    app.register_blueprint(vm_yaml_bp)
    # Phase 8 blueprints
    app.register_blueprint(assistant_bp)
    app.register_blueprint(rolling_update_bp)
    # Clients (multi-tenant) + portail + rapports
    app.register_blueprint(vm_notes_bp)
    app.register_blueprint(sla_bp)
    app.register_blueprint(patch_manager_bp)
    app.register_blueprint(ssl_certs_bp)
    app.register_blueprint(config_drift_bp)
    app.register_blueprint(ssh_key_inventory_bp)
    app.register_blueprint(runbooks_bp)
    app.register_blueprint(dr_plans_bp)
    app.register_blueprint(hw_health_bp)
    app.register_blueprint(restore_wizard_bp)
    app.register_blueprint(log_aggregation_bp)
    app.register_blueprint(sysadmin_report_bp)
    app.register_blueprint(health_deps_bp)
    app.register_blueprint(alert_rules_bp)
    app.register_blueprint(systemd_bp)
    app.register_blueprint(processes_bp)
    app.register_blueprint(packages_bp)
    app.register_blueprint(unix_users_bp)
    app.register_blueprint(cron_manager_bp)
    app.register_blueprint(port_scanner_bp)
    app.register_blueprint(backup_verify_bp)
    app.register_blueprint(cmdb_bp)
    app.register_blueprint(change_log_bp)
    app.register_blueprint(clients_bp)
    app.register_blueprint(client_creds_bp)
    app.register_blueprint(portal_bp)
    app.register_blueprint(client_reports_bp)
    app.register_blueprint(smtp_bp)
    # Note : terminal_bp et ws_metrics sont initialisés via init_*(app) dans app.py (flask-sock)
