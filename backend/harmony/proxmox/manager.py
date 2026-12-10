# -*- coding: utf-8 -*-
"""
Harmony — gestionnaire multi-cluster.

Maintient un pool de ProxmoxClient actifs, un par cluster enregistré.
Thread-safe.
"""

import threading
import logging
from typing import Any, Dict, Optional
from .client import ProxmoxClient

logger = logging.getLogger('harmony.manager')

_lock = threading.Lock()
_clients: Dict[str, Any] = {}


def register(cluster_id: str, client: Any):
    with _lock:
        _clients[cluster_id] = client
    host = getattr(client, 'host', cluster_id)
    logger.info(f'[manager] Cluster enregistré: {cluster_id} ({host})')


def unregister(cluster_id: str):
    with _lock:
        _clients.pop(cluster_id, None)


def get(cluster_id: str) -> Optional[Any]:
    with _lock:
        return _clients.get(cluster_id)


class ClusterNotConnected(RuntimeError):
    pass


def require(cluster_id: str) -> Any:
    """Comme get(), mais un cluster absent est une erreur."""
    client = get(cluster_id)
    if not client:
        raise ClusterNotConnected(f'Cluster {cluster_id} non connecté' if cluster_id
                                  else 'Aucun cluster choisi')
    return client


def all_clients() -> Dict[str, Any]:
    with _lock:
        return dict(_clients)


def ids() -> list:
    with _lock:
        return list(_clients.keys())
