# -*- coding: utf-8 -*-
"""
Harmony — plugin Docker Engine via API REST.

Utilise l'API REST Docker (v1.43+). Pas de dépendance python-docker.
Supporte mode standalone et mode Swarm (nœuds via /swarm).
"""

import logging
import requests
from typing import Any

from harmony import trust
from harmony.plugins.base import BaseHypervisorClient, path_part

logger = logging.getLogger('harmony.plugin.docker')

LOCAL = ('localhost', '127.0.0.1')

# Mapping états Docker → statut normalisé
_STATE_MAP = {
    'running':    'running',
    'exited':     'stopped',
    'stopped':    'stopped',
    'paused':     'paused',
    'restarting': 'running',
    'removing':   'stopped',
    'dead':       'error',
    'created':    'stopped',
}

# Mapping actions Harmony → endpoints Docker
_ACTION_MAP = {
    'start':    'start',
    'stop':     'stop',
    'reboot':   'restart',
    'restart':  'restart',
    'shutdown': 'stop',
    'kill':     'kill',
}


class DockerClient(BaseHypervisorClient):
    """
    Client Docker Engine via API REST (unix socket ou TCP).
    Host peut être :
      - 'unix:///var/run/docker.sock' pour le socket Unix
      - Une adresse IP/hostname pour TCP
    """

    def __init__(self, host: str, port: int = 2376,
                 tls: bool = False, timeout: int = 15,
                 api_version: str = 'v1.43',
                 client_cert: str = '', client_key: str = ''):
        self.host = host
        self.port = port
        self.tls = tls
        self.timeout = timeout
        self.api_version = api_version
        self._session = requests.Session()
        if tls:
            trust.pin(self._session, trust.client_context(client_cert, client_key) if client_cert else None)

    def _base_url(self) -> str:
        if self.host.startswith('unix://'):
            # Socket Unix — on utilise requests-unixsocket ou http+unix://
            socket_path = self.host.replace('unix://', '')
            return f'http+unix://{socket_path.replace("/", "%2F")}/{self.api_version}'
        if not self.tls and self.host not in LOCAL:
            # Sans TLS, Docker donne tous les droits à quiconque atteint son port
            raise RuntimeError("Docker sans TLS n'est accepté que sur la machine de Harmony : activer le TLS")
        scheme = 'https' if self.tls else 'http'
        return f'{scheme}://{self.host}:{self.port}/{self.api_version}'

    def _get(self, path: str, params: dict = None):
        try:
            resp = self._session.get(
                f'{self._base_url()}{path}',
                params=params,
                timeout=self.timeout,
            )
            resp.raise_for_status()
            return resp.json()
        except requests.RequestException as e:
            raise RuntimeError(f'Docker GET {path} failed: {e}') from e

    def _post(self, path: str, params: dict = None, json_body: dict = None):
        try:
            resp = self._session.post(
                f'{self._base_url()}{path}',
                params=params,
                json=json_body,
                timeout=self.timeout,
            )
            # 204 = No Content (succès sans corps)
            if resp.status_code == 204:
                return {}
            resp.raise_for_status()
            return resp.json() if resp.content else {}
        except requests.RequestException as e:
            raise RuntimeError(f'Docker POST {path} failed: {e}') from e

    # ── Interface BaseHypervisorClient ────────────────────────────────────────

    def get_type(self) -> str:
        return 'docker'

    def ping(self) -> tuple[bool, str]:
        try:
            info = self._get('/version')
            version = info.get('Version', '?')
            api_ver = info.get('ApiVersion', '?')
            return True, f'Docker {version} (API {api_ver})'
        except Exception as e:
            return False, f'Docker error: {e}'

    def nodes(self) -> list[dict]:
        """Retourne les nœuds Swarm ou le host seul en mode standalone."""
        try:
            swarm_info = self._get('/swarm')
            if isinstance(swarm_info, dict) and swarm_info.get('ID'):
                # Mode Swarm — lister les nœuds
                swarm_nodes = self._get('/nodes') or []
                result = []
                for n in swarm_nodes:
                    spec = n.get('Spec', {})
                    desc = n.get('Description', {})
                    status = n.get('Status', {})
                    resources = desc.get('Resources', {})
                    nano_cpus = resources.get('NanoCPUs', 0)
                    mem_bytes = resources.get('MemoryBytes', 0)
                    result.append({
                        'id':     n.get('ID', ''),
                        'name':   desc.get('Hostname', n.get('ID', '')),
                        'status': 'online' if status.get('State') == 'ready' else 'offline',
                        'cpu':    0,
                        'maxcpu': int(nano_cpus / 1_000_000_000) or 1,
                        'mem':    0,
                        'maxmem': mem_bytes,
                    })
                return result
        except Exception:
            pass
        # Mode standalone — retourner le host seul
        try:
            info = self._get('/info')
            ncpu = info.get('NCPU', 1)
            mem = info.get('MemTotal', 0)
            return [{
                'id':     self.host,
                'name':   info.get('Name', self.host),
                'status': 'online',
                'cpu':    0,
                'maxcpu': ncpu,
                'mem':    0,
                'maxmem': mem,
            }]
        except Exception as e:
            logger.warning(f'[docker] nodes() failed: {e}')
            return [{'id': self.host, 'name': self.host, 'status': 'unknown',
                     'cpu': 0, 'maxcpu': 1, 'mem': 0, 'maxmem': 0}]

    def vms(self) -> list[dict]:
        """Liste tous les containers (running + stopped)."""
        try:
            containers = self._get('/containers/json', params={'all': 'true'}) or []
            result = []
            for c in containers:
                state_raw = c.get('State', 'exited').lower()
                status = _STATE_MAP.get(state_raw, state_raw)
                container_id = c.get('Id', '')
                names = c.get('Names', [container_id[:12]])
                name = names[0].lstrip('/') if names else container_id[:12]
                # Mémoire : disponible dans /stats mais coûteux — on met 0 ici
                result.append({
                    'vmid':   container_id[:12],
                    'name':   name,
                    'status': status,
                    'cpu':    0,
                    'mem':    0,
                    'maxmem': 0,
                    'node':   self.host,
                    'type':   'docker',
                })
            return result
        except Exception as e:
            logger.warning(f'[docker] vms() failed: {e}')
            return []

    def vm_action(self, node: str, vm_type: str, vmid: Any, action: str) -> dict:
        """Exécute une action sur un container Docker."""
        docker_action = _ACTION_MAP.get(action)
        if not docker_action:
            raise ValueError(f'Action inconnue pour Docker: {action}')
        try:
            self._post(f'/containers/{path_part(vmid)}/{docker_action}')
            return {'status': 'ok', 'action': action, 'vmid': vmid}
        except Exception as e:
            raise RuntimeError(f'Docker vm_action {action} sur {vmid} échouée: {e}') from e

    def vm_status(self, node: str, vm_type: str, vmid: Any) -> dict:
        """Retourne le statut et les stats d'un container."""
        try:
            # Obtenir l'état basique
            containers = self._get('/containers/json', params={'all': 'true'}) or []
            state_raw = 'exited'
            for c in containers:
                cid = c.get('Id', '')
                if cid.startswith(str(vmid)) or cid[:12] == str(vmid)[:12]:
                    state_raw = c.get('State', 'exited').lower()
                    break
            status = _STATE_MAP.get(state_raw, state_raw)
            # Stats (stream=false pour une lecture ponctuelle)
            mem_usage = 0
            mem_limit = 0
            cpu_pct = 0.0
            try:
                stats = self._get(f'/containers/{path_part(vmid)}/stats', params={'stream': 'false'})
                if isinstance(stats, dict):
                    mem_stats = stats.get('memory_stats', {})
                    mem_usage = mem_stats.get('usage', 0)
                    mem_limit = mem_stats.get('limit', 0)
                    # Calcul CPU %
                    cpu_stats = stats.get('cpu_stats', {})
                    pre_cpu_stats = stats.get('precpu_stats', {})
                    cpu_delta = (cpu_stats.get('cpu_usage', {}).get('total_usage', 0)
                                 - pre_cpu_stats.get('cpu_usage', {}).get('total_usage', 0))
                    system_delta = (cpu_stats.get('system_cpu_usage', 0)
                                    - pre_cpu_stats.get('system_cpu_usage', 0))
                    num_cpus = len(cpu_stats.get('cpu_usage', {}).get('percpu_usage', [1]))
                    if system_delta > 0 and cpu_delta > 0:
                        cpu_pct = (cpu_delta / system_delta) * num_cpus
            except Exception:
                pass
            return {
                'status': status,
                'cpu':    cpu_pct,
                'mem':    mem_usage,
                'maxmem': mem_limit,
                'uptime': 0,
            }
        except Exception as e:
            return {'status': 'unknown', 'error': str(e)}
