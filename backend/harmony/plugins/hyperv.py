# -*- coding: utf-8 -*-
"""
Harmony — plugin Microsoft Hyper-V via WinRM + PowerShell.

Utilise pywinrm pour exécuter des commandes PowerShell sur l'hôte Hyper-V.
Dépendance : pywinrm>=0.4.3
"""

import json
import logging
from typing import Any

from harmony import trust
from harmony.plugins.base import BaseHypervisorClient

# PowerShell lit aussi les apostrophes typographiques comme des guillemets simples
_PS_QUOTES = "'\u2018\u2019\u201a\u201b"


def ps_literal(value: Any) -> str:
    """Chaîne PowerShell entre guillemets simples : rien n'y est interprété (pas de $(...))."""
    text = str(value)
    for q in _PS_QUOTES:
        text = text.replace(q, q * 2)
    return f"'{text}'"


logger = logging.getLogger('harmony.plugin.hyperv')

HTTP_PORT = 5985

# Mapping états Hyper-V → statut normalisé
_STATE_MAP = {
    'running':    'running',
    'off':        'stopped',
    'paused':     'paused',
    'saved':      'suspended',
    'starting':   'running',
    'stopping':   'stopped',
    'saving':     'suspended',
    'restoring':  'running',
    'resetting':  'running',
}

# Mapping actions Harmony → cmdlets PowerShell
_ACTION_MAP = {
    'start':    'Start-VM',
    'stop':     'Stop-VM -Force',
    'shutdown': 'Stop-VM',
    'reboot':   'Restart-VM -Force',
    'reset':    'Restart-VM -Force',
}


class HyperVClient(BaseHypervisorClient):
    """
    Client Hyper-V via WinRM + PowerShell.
    Nécessite que WinRM soit activé sur l'hôte Hyper-V.
    """

    def __init__(self, host: str, username: str = '', password: str = '',
                 transport: str = 'ntlm', timeout: int = 30,
                 port: int = 5986, verify_ssl: bool = False):
        self.host = host
        self.username = username
        self.password = password
        self.transport = transport
        self.timeout = timeout
        self.port = port
        self.verify_ssl = verify_ssl

    def _get_session(self):
        """Crée et retourne une session WinRM."""
        try:
            import winrm
        except ImportError:
            raise RuntimeError('pywinrm requis pour le plugin Hyper-V (pip install pywinrm)')
        # 5985 est le port HTTP de Windows : le mot de passe n'y circule pas, les échanges sont
        # chiffrés par NTLM, mais l'identité du serveur n'est pas vérifiée. Ailleurs : HTTPS.
        http = self.port == HTTP_PORT
        session = winrm.Session(
            f'{"http" if http else "https"}://{self.host}:{self.port}/wsman',
            auth=(self.username, self.password),
            transport=self.transport,
            message_encryption='always' if http else 'auto',
            # pywinrm exige une attente plus longue que la commande
            read_timeout_sec=self.timeout + 10,
            operation_timeout_sec=self.timeout,
        )
        if not http and not self.verify_ssl:
            trust.pin(session.protocol.transport.build_session())
        return session

    def _run_ps(self, script: str) -> str:
        """Exécute un script PowerShell et retourne stdout. Lève RuntimeError si erreur."""
        session = self._get_session()
        result = session.run_ps(script)
        if result.status_code != 0:
            stderr = result.std_err.decode('utf-8', errors='replace').strip()
            raise RuntimeError(f'PowerShell error (rc={result.status_code}): {stderr}')
        return result.std_out.decode('utf-8', errors='replace').strip()

    def _run_ps_json(self, script: str) -> Any:
        """Exécute un script PS qui génère du JSON et retourne le résultat parsé."""
        out = self._run_ps(script + ' | ConvertTo-Json -Depth 3 -Compress')
        if not out:
            return []
        try:
            parsed = json.loads(out)
            # PowerShell retourne un objet au lieu d'un array si 1 seul élément
            if isinstance(parsed, dict):
                return [parsed]
            return parsed
        except json.JSONDecodeError:
            return []

    # ── Interface BaseHypervisorClient ────────────────────────────────────────

    def get_type(self) -> str:
        return 'hyperv'

    def ping(self) -> tuple[bool, str]:
        try:
            session = self._get_session()
            result = session.run_cmd('echo ok')
            if result.status_code == 0:
                return True, f'Hyper-V WinRM OK ({self.host})'
            return False, f'WinRM cmd failed rc={result.status_code}'
        except Exception as e:
            return False, f'Hyper-V WinRM error: {e}'

    def nodes(self) -> list[dict]:
        """Retourne l'hôte Hyper-V comme nœud unique avec ses stats."""
        try:
            items = self._run_ps_json(
                'Get-VMHost | Select-Object Name,LogicalProcessorCount,MemoryCapacity'
            )
            result = []
            for item in (items if isinstance(items, list) else [items]):
                name = item.get('Name', self.host)
                cpu_count = int(item.get('LogicalProcessorCount', 1))
                mem_total = int(item.get('MemoryCapacity', 0))
                result.append({
                    'id':     name,
                    'name':   name,
                    'status': 'online',
                    'cpu':    0,
                    'maxcpu': cpu_count,
                    'mem':    0,
                    'maxmem': mem_total,
                })
            return result
        except Exception as e:
            logger.warning(f'[hyperv] nodes() failed: {e}')
            return [{'id': self.host, 'name': self.host, 'status': 'unknown',
                     'cpu': 0, 'maxcpu': 1, 'mem': 0, 'maxmem': 0}]

    def vms(self) -> list[dict]:
        """Liste les VMs Hyper-V via Get-VM."""
        try:
            items = self._run_ps_json(
                'Get-VM | Select-Object Name,Id,State,ProcessorCount,'
                'MemoryAssigned,MemoryStartup,ComputerName'
            )
            result = []
            for item in (items if isinstance(items, list) else [items]):
                state_raw = str(item.get('State', 'Off')).lower()
                status = _STATE_MAP.get(state_raw, state_raw)
                mem_assigned = int(item.get('MemoryAssigned', 0))
                mem_startup = int(item.get('MemoryStartup', 0))
                result.append({
                    'vmid':   str(item.get('Id', item.get('Name', ''))),
                    'name':   item.get('Name', ''),
                    'status': status,
                    'cpu':    0,
                    'mem':    mem_assigned,
                    'maxmem': mem_startup,
                    'node':   item.get('ComputerName', self.host),
                    'type':   'qemu',
                })
            return result
        except Exception as e:
            logger.warning(f'[hyperv] vms() failed: {e}')
            return []

    def vm_action(self, node: str, vm_type: str, vmid: Any, action: str) -> dict:
        """Exécute une action PowerShell sur une VM Hyper-V."""
        cmdlet = _ACTION_MAP.get(action)
        if not cmdlet:
            raise ValueError(f'Action inconnue pour Hyper-V: {action}')
        # vmid peut être un ID GUID ou un nom — on essaie les deux
        try:
            # Tenter par nom en priorité (plus lisible)
            self._run_ps(f'{cmdlet} -Name {ps_literal(vmid)} -ErrorAction Stop')
            return {'status': 'ok', 'action': action, 'vmid': vmid}
        except RuntimeError:
            try:
                self._run_ps(f'{cmdlet} -Id {ps_literal(vmid)} -ErrorAction Stop')
                return {'status': 'ok', 'action': action, 'vmid': vmid}
            except Exception as e:
                raise RuntimeError(f'Hyper-V vm_action {action} sur {vmid} échouée: {e}') from e

    def vm_status(self, node: str, vm_type: str, vmid: Any) -> dict:
        """Retourne le statut d'une VM Hyper-V."""
        try:
            items = self._run_ps_json(
                f'Get-VM -Name {ps_literal(vmid)} | Select-Object State,CPUUsage,MemoryAssigned,MemoryStartup'
            )
            if not items:
                # Essayer par ID
                items = self._run_ps_json(
                    f'Get-VM -Id {ps_literal(vmid)} | Select-Object State,CPUUsage,MemoryAssigned,MemoryStartup'
                )
            if not items:
                return {'status': 'unknown'}
            item = items[0] if isinstance(items, list) else items
            state_raw = str(item.get('State', 'Off')).lower()
            status = _STATE_MAP.get(state_raw, state_raw)
            cpu_usage = float(item.get('CPUUsage', 0)) / 100.0
            mem_assigned = int(item.get('MemoryAssigned', 0))
            mem_startup = int(item.get('MemoryStartup', 0))
            return {
                'status': status,
                'cpu':    cpu_usage,
                'mem':    mem_assigned,
                'maxmem': mem_startup,
                'uptime': 0,
            }
        except Exception as e:
            return {'status': 'unknown', 'error': str(e)}
