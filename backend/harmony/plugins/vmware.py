# -*- coding: utf-8 -*-
"""
Harmony — plugin VMware vSphere (API REST vSphere 7+/8).

Utilise l'API REST vSphere native (pas pyVmomi).
Base URL : https://{host}:{port}/api/
"""

import logging
import requests
import urllib3
from typing import Any

from harmony import trust
from harmony.plugins.base import BaseHypervisorClient, path_part

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)
logger = logging.getLogger('harmony.plugin.vmware')

# Mapping des états de power vSphere → status normalisé
_POWER_MAP = {
    'POWERED_ON':  'running',
    'POWERED_OFF': 'stopped',
    'SUSPENDED':   'suspended',
}

# Mapping des actions Harmony → actions vSphere
_ACTION_MAP = {
    'start':    'start',
    'stop':     'stop',
    'reboot':   'reset',
    'shutdown': 'shutdown',
    'reset':    'reset',
}


class VMwareClient(BaseHypervisorClient):
    """
    Client pour l'API REST vSphere 7+ / 8.
    Authentification par session token (Bearer).
    """

    def __init__(self, host: str, port: int = 443,
                 username: str = '', password: str = '',
                 verify_ssl: bool = False, timeout: int = 15):
        self.host = host
        self.port = port
        self.username = username
        self.password = password
        self.verify_ssl = verify_ssl
        self.timeout = timeout
        self._session_token: str = None
        self._http = requests.Session()
        if not verify_ssl:
            trust.pin(self._http)

    def _base_url(self) -> str:
        return f'https://{self.host}:{self.port}/api'

    def _authenticate(self) -> str:
        """Crée une session vSphere et retourne le token Bearer."""
        resp = self._http.post(
            f'{self._base_url()}/session',
            auth=(self.username, self.password),
            timeout=self.timeout,
        )
        if resp.status_code not in (200, 201):
            raise RuntimeError(f'vSphere auth failed {resp.status_code}: {resp.text[:200]}')
        token = resp.json()
        if not token:
            raise RuntimeError('vSphere returned empty session token')
        return token

    def _ensure_session(self):
        if not self._session_token:
            self._session_token = self._authenticate()

    def _headers(self) -> dict:
        return {'vmware-api-session-id': self._session_token}

    def _get(self, path: str, params: dict = None):
        self._ensure_session()
        try:
            resp = self._http.get(
                f'{self._base_url()}{path}',
                headers=self._headers(),
                params=params,
                timeout=self.timeout,
            )
            if resp.status_code == 401:
                # Token expiré — re-authentifier et réessayer
                self._session_token = self._authenticate()
                resp = self._http.get(
                    f'{self._base_url()}{path}',
                    headers=self._headers(),
                    params=params,
                    timeout=self.timeout,
                )
            resp.raise_for_status()
            return resp.json()
        except requests.RequestException as e:
            raise RuntimeError(f'vSphere GET {path} failed: {e}') from e

    def _post(self, path: str, params: dict = None, json_body: dict = None):
        self._ensure_session()
        try:
            resp = self._http.post(
                f'{self._base_url()}{path}',
                headers=self._headers(),
                params=params,
                json=json_body,
                timeout=self.timeout,
            )
            if resp.status_code == 401:
                self._session_token = self._authenticate()
                resp = self._http.post(
                    f'{self._base_url()}{path}',
                    headers=self._headers(),
                    params=params,
                    json=json_body,
                    timeout=self.timeout,
                )
            resp.raise_for_status()
            return resp.json() if resp.content else {}
        except requests.RequestException as e:
            raise RuntimeError(f'vSphere POST {path} failed: {e}') from e

    # ── Interface BaseHypervisorClient ────────────────────────────────────────

    def get_type(self) -> str:
        return 'vmware'

    def ping(self) -> tuple[bool, str]:
        try:
            self._session_token = self._authenticate()
            # Vérifier l'API en récupérant les infos de l'API
            info = self._get('/vcenter/datacenter')
            return True, f'vSphere OK ({len(info) if isinstance(info, list) else "connected"})'
        except Exception as e:
            return False, f'vSphere error: {e}'

    def nodes(self) -> list[dict]:
        """Liste les hôtes ESXi via /api/vcenter/host."""
        try:
            hosts = self._get('/vcenter/host') or []
            result = []
            for h in hosts:
                result.append({
                    'id':     h.get('host', ''),
                    'name':   h.get('name', h.get('host', '')),
                    'status': 'online' if h.get('connection_state') == 'CONNECTED' else 'offline',
                    'cpu':    0,
                    'maxcpu': h.get('cpu_count', 1),
                    'mem':    0,
                    'maxmem': h.get('memory_size_MiB', 0) * 1024 * 1024,
                })
            return result
        except Exception as e:
            logger.warning(f'[vmware] nodes() failed: {e}')
            return []

    def vms(self) -> list[dict]:
        """Liste les VMs via /api/vcenter/vm."""
        try:
            vms_list = self._get('/vcenter/vm') or []
            result = []
            for vm in vms_list:
                power = vm.get('power_state', 'POWERED_OFF')
                result.append({
                    'vmid':   vm.get('vm', ''),
                    'name':   vm.get('name', vm.get('vm', '')),
                    'status': _POWER_MAP.get(power, power.lower()),
                    'cpu':    0,
                    'mem':    vm.get('memory_size_MiB', 0) * 1024 * 1024,
                    'maxmem': vm.get('memory_size_MiB', 0) * 1024 * 1024,
                    'node':   '',
                    'type':   'qemu',
                })
            return result
        except Exception as e:
            logger.warning(f'[vmware] vms() failed: {e}')
            return []

    def vm_action(self, node: str, vm_type: str, vmid: Any, action: str) -> dict:
        """Exécute une action de power sur une VM vSphere."""
        vsphere_action = _ACTION_MAP.get(action)
        if not vsphere_action:
            raise ValueError(f'Action inconnue pour VMware: {action}')
        try:
            self._post(f'/vcenter/vm/{path_part(vmid)}/power', params={'action': vsphere_action})
            return {'status': 'ok', 'action': action, 'vmid': vmid}
        except Exception as e:
            raise RuntimeError(f'vSphere vm_action {action} sur {vmid} échouée: {e}') from e

    def vm_status(self, node: str, vm_type: str, vmid: Any) -> dict:
        """Retourne le statut de la VM via /api/vcenter/vm/{id}/power."""
        try:
            data = self._get(f'/vcenter/vm/{path_part(vmid)}/power')
            power = data.get('state', 'POWERED_OFF') if isinstance(data, dict) else 'POWERED_OFF'
            return {
                'status': _POWER_MAP.get(power, power.lower()),
                'cpu':    0,
                'mem':    0,
                'maxmem': 0,
                'uptime': 0,
            }
        except Exception as e:
            return {'status': 'unknown', 'error': str(e)}
