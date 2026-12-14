"""
Droits par rôle.

admin   tout
viewer  lecture seule, hors secrets, consoles et administration
client  son portail uniquement

Un rôle inconnu n'a accès qu'à son propre compte.
"""

ADMIN, VIEWER, CLIENT = 'admin', 'viewer', 'client'

# Les comptes client se créent depuis la fiche du client, pas ici.
ASSIGNABLE_ROLES = (ADMIN, VIEWER)

ACCOUNT_ENDPOINTS = frozenset({
    'auth.me', 'auth.update_me', 'auth.change_password',
    'auth.totp_setup', 'auth.totp_confirm', 'auth.totp_disable',
})

# Interdits au viewer même en lecture : secrets, données clients, prise en main.
# Le blueprint 'users' concerne les comptes Proxmox.
ADMIN_BLUEPRINTS = frozenset({
    'auth', 'apikeys', 'trust', 'users', 'audit', 'credentials', 'smtp',
    'clients', 'client_credentials', 'client_reports', 'portal',
    'notifications', 'event_webhooks', 'ansible', 'postinstall',
    'console', 'cloudinit', 'wireguard', 'pfsense',
    'rolling_update',  # montre les commandes lancées et leur sortie
    # Journaux et lignes de commande des nœuds : peuvent contenir des mots de passe
    'log_aggregation', 'logstream', 'process_monitor',
})
ADMIN_ENDPOINTS = frozenset({
    'alerts.list_rules',             # URL de webhooks
    'kubernetes.list_k8s_clusters',  # tokens
    'clusters.get_settings',         # identifiants (sans les secrets)
    'marketplace.get_plugin_settings_route',
    'zammad.get_config',
    'knowledge_base.get_kb_config',
})

# Liste blanche : un WebSocket est en général une prise en main (SSH, VNC).
VIEWER_WEBSOCKETS = frozenset({'ws_metrics'})


def is_allowed(role: str, endpoint: str, method: str, websocket: bool = False) -> bool:
    if role == ADMIN or endpoint in ACCOUNT_ENDPOINTS:
        return True
    blueprint = endpoint.rpartition('.')[0]
    if role == CLIENT:
        return blueprint == 'portal'
    if role == VIEWER:
        if websocket:
            return endpoint in VIEWER_WEBSOCKETS
        return (method in ('GET', 'HEAD')
                and blueprint not in ADMIN_BLUEPRINTS
                and endpoint not in ADMIN_ENDPOINTS)
    return False
