"""
Plugin KVM/libvirt via SSH + virsh.

Connexion SSH avec paramiko, pas de dépendance libvirt-python.
Fonctionne avec n'importe quel hôte KVM accessible en SSH.
"""

import shlex
import logging
from typing import Any, Optional

from harmony.plugins.base import BaseHypervisorClient

logger = logging.getLogger('harmony.plugin.libvirt')

# Mapping virsh state → statut normalisé
_STATE_MAP = {
    'running':    'running',
    'idle':       'running',
    'paused':     'paused',
    'in shutdown': 'stopped',
    'shut off':   'stopped',
    'crashed':    'error',
    'pmsuspended': 'suspended',
}

# Mapping actions Harmony → virsh
_ACTION_MAP = {
    'start':    'start',
    'stop':     'destroy',
    'shutdown': 'shutdown',
    'reboot':   'reboot',
    'reset':    'reset',
}


class LibvirtClient(BaseHypervisorClient):
    """
    Client KVM/libvirt via SSH + commandes virsh.
    Utilise paramiko pour la connexion SSH.
    """

    def __init__(self, host: str, username: str = 'root',
                 ssh_key: Optional[str] = None, password: Optional[str] = None,
                 port: int = 22, timeout: int = 15):
        self.host = host
        self.username = username
        self.ssh_key = ssh_key
        self.password = password
        self.port = port
        self.timeout = timeout

    def _connect(self):
        """Crée et retourne une connexion SSH paramiko."""
        try:
            import paramiko  # noqa: F401 (vérifie seulement sa présence)
        except ImportError:
            raise RuntimeError('paramiko requis pour le plugin libvirt (pip install paramiko)')
        from harmony import trust
        ssh = trust.ssh_client()
        connect_kwargs = {
            'hostname': self.host,
            'port': self.port,
            'username': self.username,
            'timeout': self.timeout,
        }
        if self.ssh_key:
            connect_kwargs.update(trust.ssh_key_options(self.ssh_key))
        elif self.password:
            connect_kwargs['password'] = self.password
        ssh.connect(**connect_kwargs)
        return ssh

    def _exec(self, cmd: str) -> tuple[int, str, str]:
        """Exécute une commande SSH et retourne (returncode, stdout, stderr)."""
        ssh = self._connect()
        try:
            stdin, stdout, stderr = ssh.exec_command(cmd, timeout=self.timeout)
            rc = stdout.channel.recv_exit_status()
            out = stdout.read().decode('utf-8', errors='replace')
            err = stderr.read().decode('utf-8', errors='replace')
            return rc, out, err
        finally:
            ssh.close()

    def _virsh(self, *args) -> str:
        """Exécute virsh avec ces arguments (échappés un à un) et retourne stdout. RuntimeError si rc != 0."""
        args = ' '.join(shlex.quote(str(a)) for a in args)
        rc, out, err = self._exec(f'virsh {args}')
        if rc != 0:
            raise RuntimeError(f'virsh {args} failed (rc={rc}): {err.strip()}')
        return out

    # ── Interface BaseHypervisorClient ────────────────────────────────────────

    def get_type(self) -> str:
        return 'libvirt'

    def ping(self) -> tuple[bool, str]:
        try:
            out = self._virsh('version', '--daemon')
            # Extraire version
            for line in out.splitlines():
                if 'Running against daemon' in line or 'Using library' in line:
                    return True, f'libvirt OK: {line.strip()}'
            return True, 'libvirt OK'
        except Exception as e:
            return False, f'SSH failed: {e}'

    def nodes(self) -> list[dict]:
        """Retourne un nœud unique (l'hôte KVM lui-même) avec stats CPU/mémoire."""
        try:
            # Infos CPU
            cpu_count = 0
            mem_total = 0
            mem_free = 0
            try:
                cpu_out = self._virsh('nodecpustats', '--percent')
                for line in cpu_out.splitlines():
                    if 'cpu_count' in line.lower():
                        parts = line.split(':')
                        if len(parts) >= 2:
                            cpu_count = int(parts[1].strip())
            except Exception:
                pass
            try:
                mem_out = self._virsh('nodememstats')
                for line in mem_out.splitlines():
                    line = line.strip()
                    if line.startswith('total'):
                        parts = line.split()
                        if len(parts) >= 3:
                            mem_total = int(parts[2]) * 1024  # kB → bytes
                    elif line.startswith('free') or line.startswith('unused'):
                        parts = line.split()
                        if len(parts) >= 3:
                            mem_free = int(parts[2]) * 1024
            except Exception:
                pass
            return [{
                'id':     self.host,
                'name':   self.host,
                'status': 'online',
                'cpu':    0,
                'maxcpu': cpu_count or 1,
                'mem':    mem_total - mem_free,
                'maxmem': mem_total,
            }]
        except Exception as e:
            logger.warning(f'[libvirt] nodes() failed: {e}')
            return [{'id': self.host, 'name': self.host, 'status': 'unknown',
                     'cpu': 0, 'maxcpu': 1, 'mem': 0, 'maxmem': 0}]

    def vms(self) -> list[dict]:
        """Liste les domaines libvirt via virsh list --all."""
        try:
            out = self._virsh('list', '--all')
            result = []
            lines = out.splitlines()
            # Sauter les 2 premières lignes (header + séparateur)
            for line in lines[2:]:
                line = line.strip()
                if not line:
                    continue
                parts = line.split(None, 2)
                if len(parts) < 3:
                    continue
                _id_col, name, state_raw = parts
                state = state_raw.strip().lower()
                normalized = _STATE_MAP.get(state, state)
                # Récupérer les infos détaillées
                mem = 0
                maxmem = 0
                vcpus = 0
                try:
                    info_out = self._virsh('dominfo', name)
                    for info_line in info_out.splitlines():
                        info_line = info_line.strip()
                        if info_line.lower().startswith('used memory'):
                            parts2 = info_line.split(':')
                            if len(parts2) >= 2:
                                mem = int(parts2[1].strip().split()[0]) * 1024
                        elif info_line.lower().startswith('max memory'):
                            parts2 = info_line.split(':')
                            if len(parts2) >= 2:
                                maxmem = int(parts2[1].strip().split()[0]) * 1024
                        elif info_line.lower().startswith('cpu(s)'):
                            parts2 = info_line.split(':')
                            if len(parts2) >= 2:
                                vcpus = int(parts2[1].strip())
                except Exception:
                    pass
                result.append({
                    'vmid':   name,
                    'name':   name,
                    'status': normalized,
                    'cpu':    0,
                    'maxcpu': vcpus,
                    'mem':    mem,
                    'maxmem': maxmem,
                    'node':   self.host,
                    'type':   'qemu',
                })
            return result
        except Exception as e:
            logger.warning(f'[libvirt] vms() failed: {e}')
            return []

    def vm_action(self, node: str, vm_type: str, vmid: Any, action: str) -> dict:
        """Exécute une action virsh sur un domaine."""
        virsh_action = _ACTION_MAP.get(action)
        if not virsh_action:
            raise ValueError(f'Action inconnue pour libvirt: {action}')
        try:
            out = self._virsh(virsh_action, vmid)
            return {'status': 'ok', 'action': action, 'vmid': vmid, 'output': out.strip()}
        except Exception as e:
            raise RuntimeError(f'libvirt vm_action {action} sur {vmid} échouée: {e}') from e

    def vm_status(self, node: str, vm_type: str, vmid: Any) -> dict:
        """Retourne le statut d'un domaine via virsh domstate + domstats."""
        try:
            state_out = self._virsh('domstate', vmid)
            state = state_out.strip().lower()
            normalized = _STATE_MAP.get(state, state)
            # Récupérer stats
            mem = 0
            maxmem = 0
            cpu = 0
            try:
                stats_out = self._virsh('domstats', '--balloon', vmid)
                for line in stats_out.splitlines():
                    line = line.strip()
                    if 'balloon.current' in line:
                        mem = int(line.split('=')[1]) * 1024
                    elif 'balloon.maximum' in line:
                        maxmem = int(line.split('=')[1]) * 1024
            except Exception:
                pass
            return {
                'status': normalized,
                'cpu':    cpu,
                'mem':    mem,
                'maxmem': maxmem,
                'uptime': 0,
            }
        except Exception as e:
            return {'status': 'unknown', 'error': str(e)}
