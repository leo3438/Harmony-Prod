# -*- coding: utf-8 -*-
"""
Harmony — plugin XCP-ng / XenServer via XAPI XML-RPC.

Utilise xmlrpc.client (stdlib Python) — aucune dépendance externe.
XAPI endpoint : http://{host}/RPC2
"""

import logging
import xmlrpc.client
from typing import Any

from harmony import trust
from harmony.plugins.base import BaseHypervisorClient

logger = logging.getLogger('harmony.plugin.xcpng')

# Mapping power_state XAPI → statut normalisé
_POWER_MAP = {
    'running':   'running',
    'halted':    'stopped',
    'suspended': 'suspended',
    'paused':    'paused',
}

# Mapping des actions Harmony → méthodes XAPI
_ACTION_MAP = {
    'start':    'start',
    'stop':     'hard_shutdown',
    'shutdown': 'clean_shutdown',
    'reboot':   'clean_reboot',
    'reset':    'hard_reboot',
}


class XCPNGClient(BaseHypervisorClient):
    """
    Client XCP-ng/XenServer via XAPI XML-RPC.
    """

    def __init__(self, host: str, username: str = 'root',
                 password: str = '', verify_ssl: bool = False,
                 timeout: int = 20):
        self.host = host
        self.username = username
        self.password = password
        self.verify_ssl = verify_ssl
        self.timeout = timeout
        # Le mot de passe passe par là : jamais en HTTP
        self._url = f'https://{host}/RPC2'
        self._proxy = xmlrpc.client.ServerProxy(
            self._url, transport=None if verify_ssl else trust.PinnedTransport())
        self._session_ref: str = None

    def _login(self) -> str:
        """Ouvre une session XAPI et retourne la session ref."""
        result = self._proxy.session.login_with_password(
            self.username, self.password, '1.0', 'Harmony'
        )
        if result.get('Status') != 'Success':
            raise RuntimeError(f'XAPI login failed: {result.get("ErrorDescription", result)}')
        return result['Value']

    def _ensure_session(self) -> str:
        if not self._session_ref:
            self._session_ref = self._login()
        return self._session_ref

    def _call(self, method: str, *args):
        """Appelle une méthode XAPI avec gestion de la session expirée."""
        session = self._ensure_session()
        func = self._proxy
        for part in method.split('.'):
            func = getattr(func, part)
        result = func(session, *args)
        if isinstance(result, dict) and result.get('Status') == 'Failure':
            err = result.get('ErrorDescription', [])
            # Session invalide → re-login et réessai
            if err and 'SESSION_INVALID' in str(err[0]).upper():
                self._session_ref = self._login()
                result = func(self._session_ref, *args)
                if isinstance(result, dict) and result.get('Status') == 'Failure':
                    raise RuntimeError(f'XAPI {method} failed: {result.get("ErrorDescription")}')
            else:
                raise RuntimeError(f'XAPI {method} failed: {err}')
        if isinstance(result, dict):
            return result.get('Value', result)
        return result

    # ── Interface BaseHypervisorClient ────────────────────────────────────────

    def get_type(self) -> str:
        return 'xcpng'

    def ping(self) -> tuple[bool, str]:
        try:
            self._session_ref = self._login()
            # Récupérer infos pool
            pools = self._call('pool.get_all_records')
            pool_name = ''
            if isinstance(pools, dict) and pools:
                first = next(iter(pools.values()))
                pool_name = first.get('name_label', '')
            return True, f'XCP-ng OK{f" ({pool_name})" if pool_name else ""}'
        except Exception as e:
            return False, f'XCP-ng error: {e}'

    def nodes(self) -> list[dict]:
        """Liste les hôtes XCP-ng via host.get_all_records."""
        try:
            hosts = self._call('host.get_all_records')
            if not isinstance(hosts, dict):
                return []
            result = []
            for ref, record in hosts.items():
                metrics_ref = record.get('metrics', '')
                mem_total = 0
                mem_free = 0
                try:
                    if metrics_ref:
                        m = self._call('host_metrics.get_record', metrics_ref)
                        mem_total = int(m.get('memory_total', 0))
                        mem_free  = int(m.get('memory_free', 0))
                except Exception:
                    pass
                cpu_info = record.get('cpu_info', {})
                cpu_count = int(cpu_info.get('cpu_count', 1))
                result.append({
                    'id':     ref,
                    'name':   record.get('name_label', ref),
                    'status': 'online' if record.get('enabled') else 'offline',
                    'cpu':    0,
                    'maxcpu': cpu_count,
                    'mem':    mem_total - mem_free,
                    'maxmem': mem_total,
                })
            return result
        except Exception as e:
            logger.warning(f'[xcpng] nodes() failed: {e}')
            return []

    def vms(self) -> list[dict]:
        """Liste les VMs via VM.get_all_records (hors templates et domain 0)."""
        try:
            vms_all = self._call('VM.get_all_records')
            if not isinstance(vms_all, dict):
                return []
            result = []
            for ref, record in vms_all.items():
                # Filtrer les templates et le control domain (dom0)
                if record.get('is_a_template') or record.get('is_control_domain'):
                    continue
                power_state = record.get('power_state', 'Halted').lower()
                status = _POWER_MAP.get(power_state, power_state)
                # Mémoire en bytes
                mem_static_max = int(record.get('memory_static_max', 0))
                mem_dynamic_min = int(record.get('memory_dynamic_min', 0))
                # Trouver le nœud hôte
                resident_on = record.get('resident_on', '')
                node_name = resident_on
                try:
                    if resident_on and resident_on != 'OpaqueRef:NULL':
                        host_rec = self._call('host.get_record', resident_on)
                        node_name = host_rec.get('name_label', resident_on)
                except Exception:
                    pass
                result.append({
                    'vmid':   ref,
                    'name':   record.get('name_label', ref),
                    'status': status,
                    'cpu':    0,
                    'mem':    mem_dynamic_min,
                    'maxmem': mem_static_max,
                    'node':   node_name,
                    'type':   'qemu',
                })
            return result
        except Exception as e:
            logger.warning(f'[xcpng] vms() failed: {e}')
            return []

    def vm_action(self, node: str, vm_type: str, vmid: Any, action: str) -> dict:
        """Exécute une action XAPI sur une VM."""
        xapi_action = _ACTION_MAP.get(action)
        if not xapi_action:
            raise ValueError(f'Action inconnue pour XCP-ng: {action}')
        try:
            if xapi_action == 'start':
                # start(session_ref, vm_ref, start_paused, force)
                self._call('VM.start', vmid, False, False)
            else:
                getattr(self._proxy.VM, xapi_action)(self._ensure_session(), vmid)
            return {'status': 'ok', 'action': action, 'vmid': vmid}
        except Exception as e:
            raise RuntimeError(f'XCP-ng vm_action {action} sur {vmid} échouée: {e}') from e

    def vm_status(self, node: str, vm_type: str, vmid: Any) -> dict:
        """Retourne le statut d'une VM XAPI."""
        try:
            record = self._call('VM.get_record', vmid)
            if not isinstance(record, dict):
                return {'status': 'unknown'}
            power_state = record.get('power_state', 'Halted').lower()
            status = _POWER_MAP.get(power_state, power_state)
            mem_static_max = int(record.get('memory_static_max', 0))
            mem_dynamic_min = int(record.get('memory_dynamic_min', 0))
            return {
                'status': status,
                'cpu':    0,
                'mem':    mem_dynamic_min,
                'maxmem': mem_static_max,
                'uptime': 0,
            }
        except Exception as e:
            return {'status': 'unknown', 'error': str(e)}
