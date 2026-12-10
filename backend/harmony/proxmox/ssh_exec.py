# -*- coding: utf-8 -*-
"""
Harmony — exécution SSH sur les nœuds Proxmox.

Socle partagé par les features sysadmin qui n'ont PAS d'équivalent dans
l'API REST PVE (systemd, packages, processes, unix-users, cron, ports,
températures/SMART). Réutilise les credentials du cluster (root@pam → root).

Sécurité / robustesse :
  - pool de connexions par (cluster_id, host) avec reconnexion auto
  - skip immédiat des nœuds hors-ligne (évite les timeouts de 15 s)
  - timeouts courts, fallback propre (ssh_exec_safe → None)
"""
import logging
import threading
from typing import Optional, Tuple

from harmony import db
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.ssh')

try:
    import paramiko
    SSH_AVAILABLE = True
except ImportError:
    SSH_AVAILABLE = False
    logger.warning('[ssh] paramiko absent — features SSH en mode démo (pip install paramiko)')

_pool: dict = {}          # (cluster_id, host) -> paramiko.SSHClient
_lock = threading.Lock()


def ssh_available() -> bool:
    return SSH_AVAILABLE


def _node_ip(client, node: Optional[str]) -> str:
    """Résout l'IP d'un nœud via cluster_status ; fallback sur l'hôte du cluster."""
    if not node:
        return client.host
    try:
        for n in client.cluster_status():
            if n.get('type') == 'node' and n.get('name') == node and n.get('ip'):
                return n['ip']
    except Exception:
        pass
    return client.host


def node_online(client, node: Optional[str]) -> bool:
    """True si le nœud est online (ou si on ne sait pas — on tente)."""
    if not node:
        return True
    try:
        for n in (client.nodes() or []):
            if n.get('node') == node:
                return n.get('status') == 'online'
    except Exception:
        pass
    return True


def _creds(cluster_id: str) -> Tuple[str, str]:
    """(username SSH, password) depuis le cluster. root@pam → root."""
    conf = db.get_cluster(cluster_id) or {}
    creds = conf.get('credentials', {}) or {}
    user = (creds.get('username') or 'root@pam').split('@')[0] or 'root'
    return user, creds.get('password', '')


def _get_conn(cluster_id: str, host: str, timeout: int):
    """Récupère une connexion SSH du pool ou en ouvre une nouvelle."""
    key = (cluster_id, host)
    with _lock:
        cli = _pool.get(key)
        if cli is not None:
            tr = cli.get_transport()
            if tr and tr.is_active():
                return cli
            _pool.pop(key, None)

    user, password = _creds(cluster_id)
    cli = paramiko.SSHClient()
    cli.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    cli.connect(
        hostname=host, port=22, username=user, password=password,
        timeout=timeout, banner_timeout=timeout, auth_timeout=timeout,
        allow_agent=False, look_for_keys=False,
    )
    # Une commande longue et muette ne doit pas être prise pour une connexion morte
    cli.get_transport().set_keepalive(30)
    with _lock:
        _pool[key] = cli
    logger.debug(f'[ssh] connecté {user}@{host}')
    return cli


def ssh_exec(cluster_id: str, command: str, node: Optional[str] = None,
             timeout: int = 8) -> Tuple[str, str]:
    """
    Exécute une commande sur un nœud PVE via SSH. Renvoie (stdout, stderr).
    Lève une exception si SSH indisponible / nœud offline / échec.
    """
    if not SSH_AVAILABLE:
        raise RuntimeError('paramiko non disponible')
    client = mgr.get(cluster_id)
    if not client:
        raise RuntimeError(f'cluster {cluster_id} non connecté')
    if node and not node_online(client, node):
        raise RuntimeError(f'nœud {node} hors-ligne')

    host = _node_ip(client, node)
    cli = _get_conn(cluster_id, host, timeout)
    try:
        _stdin, stdout, stderr = cli.exec_command(command, timeout=timeout)
        out = stdout.read().decode('utf-8', 'replace')
        err = stderr.read().decode('utf-8', 'replace')
        return out, err
    except Exception:
        # Connexion peut-être morte → purge pour forcer une reconnexion au prochain appel
        with _lock:
            _pool.pop((cluster_id, host), None)
        raise


def ssh_exec_safe(cluster_id: str, command: str, node: Optional[str] = None,
                  timeout: int = 8) -> Optional[str]:
    """Variante tolérante : renvoie stdout, ou None en cas d'échec (→ fallback démo)."""
    try:
        out, _err = ssh_exec(cluster_id, command, node, timeout)
        return out
    except Exception as exc:
        logger.debug(f'[ssh] exec échec node={node}: {exc}')
        return None


def close_all():
    """Ferme toutes les connexions du pool (cleanup)."""
    with _lock:
        for cli in _pool.values():
            try:
                cli.close()
            except Exception:
                pass
        _pool.clear()
