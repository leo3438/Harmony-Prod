# -*- coding: utf-8 -*-
"""
Harmony — client Proxmox VE REST API.

Communique directement avec l'API JSON de Proxmox VE (port 8006).
Supporte l'authentification par token API (recommandé) ou par ticket de session.

Documentation PVE API : https://pve.proxmox.com/pve-docs/api-viewer/
"""

import ssl
import socket
import hashlib
import logging
import re
import requests
import urllib3
from urllib.parse import unquote
from typing import Any, Dict, Optional, Tuple

from harmony.plugins.base import BaseHypervisorClient

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

logger = logging.getLogger('harmony.pve')


class PveAuthError(Exception):
    pass


class PveApiError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


class ProxmoxClient(BaseHypervisorClient):
    """
    Client REST pour l'API Proxmox VE.

    Peut être authentifié de deux façons :
      - Token API : PVEAPIToken=user@realm!tokenid=secret  (recommandé, sans expiration)
      - Ticket de session : user@realm + password  (renouvellement automatique)
    """

    def __init__(
        self,
        host: str,
        port: int = 8006,
        token_id: str = None,
        token_secret: str = None,
        username: str = None,
        password: str = None,
        verify_ssl: bool = False,
        timeout: int = 15,
    ):
        self.host = host
        self.port = port
        self.verify_ssl = verify_ssl
        self.timeout = timeout

        self._token_id = token_id
        self._token_secret = token_secret
        self._username = username
        self._password = password

        self._ticket: Optional[str] = None
        self._csrf: Optional[str] = None

        self._session = requests.Session()
        self._session.verify = verify_ssl

    # ── Authentification ──────────────────────────────────────────────────────

    def _base_url(self) -> str:
        return f'https://{self.host}:{self.port}/api2/json'

    def _headers(self) -> Dict[str, str]:
        if self._token_id and self._token_secret:
            return {'Authorization': f'PVEAPIToken={self._token_id}={self._token_secret}'}
        if self._ticket:
            return {
                'Cookie': f'PVEAuthCookie={self._ticket}',
                'CSRFPreventionToken': self._csrf or '',
            }
        return {}

    def login(self) -> bool:
        """Authentification par ticket (username/password). Renvoie True si OK."""
        if not self._username or not self._password:
            return False
        try:
            resp = self._session.post(
                f'{self._base_url()}/access/ticket',
                data={'username': self._username, 'password': self._password},
                timeout=self.timeout,
            )
            if resp.status_code == 200:
                data = resp.json().get('data', {})
                self._ticket = data.get('ticket')
                self._csrf = data.get('CSRFPreventionToken')
                return bool(self._ticket)
            raise PveAuthError(f'Login failed {resp.status_code}: {resp.text[:200]}')
        except requests.RequestException as e:
            raise PveAuthError(str(e)) from e

    def ensure_auth(self):
        """S'assure qu'on est authentifié (token ou ticket)."""
        if self._token_id and self._token_secret:
            return  # token API, pas besoin de login
        if not self._ticket:
            if not self.login():
                raise PveAuthError("Impossible de s'authentifier sur PVE")

    # ── Requêtes HTTP de base ─────────────────────────────────────────────────

    def _request(self, method: str, path: str, **kwargs) -> Any:
        self.ensure_auth()
        ticket = self._ticket
        resp = self._send(method, path, **kwargs)
        # Un ticket Proxmox expire au bout de 2 h : se reconnecter une fois
        if resp.status_code == 401 and ticket:
            if self._ticket == ticket:
                self._ticket = None
            self.ensure_auth()
            resp = self._send(method, path, **kwargs)
        self._raise_for_status(resp)
        return resp.json().get('data')

    def _send(self, method: str, path: str, **kwargs) -> requests.Response:
        # Un nom de nœud comme « ../access/users? » ferait lire autre chose que prévu
        decoded = unquote(path)
        if '?' in path or '#' in path or '..' in decoded.split('/') or '.' in decoded.split('/'):
            raise PveApiError(400, 'Chemin Proxmox invalide')
        return self._session.request(method, f'{self._base_url()}{path}',
                                     headers=self._headers(), timeout=self.timeout, **kwargs)

    def _get(self, path: str, params: Dict = None) -> Any:
        return self._request('GET', path, params=params)

    def _post(self, path: str, data: Dict = None) -> Any:
        return self._request('POST', path, data=data or {})

    def _put(self, path: str, data: Dict = None) -> Any:
        return self._request('PUT', path, data=data or {})

    def _delete(self, path: str) -> Any:
        return self._request('DELETE', path)

    @staticmethod
    def _raise_for_status(resp: requests.Response):
        if resp.status_code < 400:
            return
        try:
            body = resp.json()
        except ValueError:
            body = None
        if not isinstance(body, dict):
            body = {'message': resp.text[:300]}
        # Proxmox donne souvent la vraie raison dans la ligne de statut HTTP,
        # avec un corps vide ({"data":null})
        errors = body.get('errors')
        details = ', '.join(f'{k} : {v}' for k, v in errors.items()) \
            if isinstance(errors, dict) else str(errors or '')
        reason = str(body.get('message') or resp.reason or '').strip()
        raise PveApiError(resp.status_code,
                          ' — '.join(p for p in (reason, details.strip()) if p)
                          or f'Erreur Proxmox {resp.status_code}')

    # ── Alias publics ─────────────────────────────────────────────────────────
    # Plusieurs blueprints (health_score, hw_health, config_drift, log_aggregation,
    # restore_wizard, process_monitor…) appellent client.get()/post() directement.
    # On expose des alias publics vers les méthodes privées pour éviter
    # une AttributeError.
    def get(self, path: str, params: Dict = None) -> Any:
        return self._get(path, params)

    def post(self, path: str, data: Dict = None) -> Any:
        return self._post(path, data)

    def put(self, path: str, data: Dict = None) -> Any:
        return self._put(path, data)

    def delete(self, path: str) -> Any:
        return self._delete(path)

    # ── API PVE ───────────────────────────────────────────────────────────────

    def version(self) -> Dict:
        return self._get('/version') or {}

    def cluster_status(self) -> list:
        return self._get('/cluster/status') or []

    def cluster_resources(self, resource_type: str = None) -> list:
        params = {'type': resource_type} if resource_type else None
        return self._get('/cluster/resources', params=params) or []

    def nodes(self) -> list:
        return self._get('/nodes') or []

    def node_status(self, node: str) -> Dict:
        return self._get(f'/nodes/{node}/status') or {}

    def node_network(self, node: str) -> list:
        return self._get(f'/nodes/{node}/network') or []

    def node_storage(self, node: str) -> list:
        return self._get(f'/nodes/{node}/storage') or []

    def vm_clone(self, node: str, vm_type: str, vmid: int,
                 newid: int, name: str = '', target: str = '',
                 storage: str = '', full: bool = True,
                 snapname: str = '', description: str = '') -> str:
        """Clone une VM ou un container. Renvoie le UPID."""
        data: dict = {'newid': newid}
        if name:        data['name' if vm_type == 'qemu' else 'hostname'] = name
        if description: data['description'] = description
        if target:      data['target']   = target
        if storage:     data['storage']  = storage
        if snapname:    data['snapname'] = snapname
        if vm_type == 'qemu':
            data['full'] = 1 if full else 0
        if vm_type == 'qemu':
            return self._post(f'/nodes/{node}/qemu/{vmid}/clone', data) or ''
        return self._post(f'/nodes/{node}/lxc/{vmid}/clone', data) or ''

    def vm_vncproxy(self, node: str, vm_type: str, vmid: int,
                    websocket: bool = True) -> Dict:
        """Crée un ticket VNC pour la console. Renvoie {ticket, port, cert, user}."""
        data = {'websocket': 1 if websocket else 0}
        if vm_type == 'qemu':
            return self._post(f'/nodes/{node}/qemu/{vmid}/vncproxy', data) or {}
        return self._post(f'/nodes/{node}/lxc/{vmid}/vncproxy', data) or {}

    def vm_termproxy(self, node: str, vm_type: str, vmid: int) -> Dict:
        """Crée un ticket xterm pour le terminal série (QEMU) ou shell (LXC)."""
        if vm_type == 'qemu':
            return self._post(f'/nodes/{node}/qemu/{vmid}/termproxy') or {}
        return self._post(f'/nodes/{node}/lxc/{vmid}/termproxy') or {}

    def storage_content(self, node: str, storage: str,
                        content: str = None, vmid: int = None) -> list:
        """Liste le contenu d'un storage (isos, backups, images…)."""
        params = {}
        if content: params['content'] = content
        if vmid:    params['vmid']    = vmid
        return self._get(f'/nodes/{node}/storage/{storage}/content', params) or []

    def node_tasks(self, node: str, limit: int = 50) -> list:
        return self._get(f'/nodes/{node}/tasks', params={'limit': limit}) or []

    def task_status(self, node: str, upid: str) -> Dict:
        return self._get(f'/nodes/{node}/tasks/{upid}/status') or {}

    def task_log(self, node: str, upid: str) -> list:
        return self._get(f'/nodes/{node}/tasks/{upid}/log') or []

    # VMs QEMU
    def qemu_list(self, node: str) -> list:
        return self._get(f'/nodes/{node}/qemu') or []

    def qemu_config(self, node: str, vmid: int) -> Dict:
        return self._get(f'/nodes/{node}/qemu/{vmid}/config') or {}

    def qemu_status(self, node: str, vmid: int) -> Dict:
        return self._get(f'/nodes/{node}/qemu/{vmid}/status/current') or {}

    def qemu_migrate(self, node: str, vmid: int, target: str, online: bool = True, **opts) -> str:
        data = {'target': target, 'online': 1 if online else 0, **opts}
        return self._post(f'/nodes/{node}/qemu/{vmid}/migrate', data)

    def qemu_remote_migrate(self, node: str, vmid: int, target_endpoint: str,
                             target_vmid: int, target_storage: str, target_bridge: str,
                             online: bool = True, delete: bool = True, bwlimit: int = None) -> str:
        data = {
            'target-endpoint': target_endpoint,
            'target-vmid': target_vmid,
            'target-storage': target_storage,
            'target-bridge': target_bridge,
            'online': 1 if online else 0,
            'delete': 1 if delete else 0,
        }
        if bwlimit:
            data['bwlimit'] = bwlimit
        return self._post(f'/nodes/{node}/qemu/{vmid}/remote_migrate', data)

    def qemu_next_id(self, vmid: int = None) -> int:
        """Un VMID libre sur ce cluster. Avec `vmid` : celui-là, ou une erreur s'il est déjà pris."""
        return int(self._get('/cluster/nextid', {'vmid': vmid} if vmid else None))

    # Containers LXC
    def lxc_list(self, node: str) -> list:
        return self._get(f'/nodes/{node}/lxc') or []

    def lxc_config(self, node: str, vmid: int) -> Dict:
        return self._get(f'/nodes/{node}/lxc/{vmid}/config') or {}

    def lxc_status(self, node: str, vmid: int) -> Dict:
        return self._get(f'/nodes/{node}/lxc/{vmid}/status/current') or {}

    def lxc_migrate(self, node: str, vmid: int, target: str, restart: bool = True, **opts) -> str:
        data = {'target': target, 'restart': 1 if restart else 0, **opts}
        return self._post(f'/nodes/{node}/lxc/{vmid}/migrate', data)

    def lxc_remote_migrate(self, node: str, vmid: int, target_endpoint: str,
                            target_vmid: int, target_storage: str, target_bridge: str,
                            delete: bool = True, bwlimit: int = None) -> str:
        data = {
            'target-endpoint': target_endpoint,
            'target-vmid': target_vmid,
            'target-storage': target_storage,
            'target-bridge': target_bridge,
            'delete': 1 if delete else 0,
        }
        if bwlimit:
            data['bwlimit'] = bwlimit
        return self._post(f'/nodes/{node}/lxc/{vmid}/remote_migrate', data)

    # Actions VM / LXC
    def vm_action(self, node: str, vm_type: str, vmid: int, action: str) -> str:
        """
        Exécute une action de cycle de vie sur une VM ou un container.
        Renvoie le UPID de la tâche PVE.

        QEMU actions : start, stop, reset, shutdown, reboot, suspend, resume
        LXC  actions : start, stop, shutdown, reboot
        """
        if vm_type == 'qemu':
            result = self._post(f'/nodes/{node}/qemu/{vmid}/status/{action}')
        else:
            result = self._post(f'/nodes/{node}/lxc/{vmid}/status/{action}')
        return result or ''

    # Snapshots VM / LXC
    def vm_snapshots(self, node: str, vm_type: str, vmid: int) -> list:
        """Liste les snapshots d'une VM ou d'un container."""
        if vm_type == 'qemu':
            return self._get(f'/nodes/{node}/qemu/{vmid}/snapshot') or []
        return self._get(f'/nodes/{node}/lxc/{vmid}/snapshot') or []

    def vm_snapshot_create(self, node: str, vm_type: str, vmid: int,
                            snapname: str, description: str = '',
                            vmstate: bool = False) -> str:
        """Crée un snapshot. Renvoie le UPID."""
        data = {'snapname': snapname}
        if description:
            data['description'] = description
        if vm_type == 'qemu':
            data['vmstate'] = 1 if vmstate else 0
            return self._post(f'/nodes/{node}/qemu/{vmid}/snapshot', data) or ''
        return self._post(f'/nodes/{node}/lxc/{vmid}/snapshot', data) or ''

    def vm_snapshot_rollback(self, node: str, vm_type: str, vmid: int, snapname: str) -> str:
        """Restaure un snapshot. Renvoie le UPID."""
        if vm_type == 'qemu':
            return self._post(f'/nodes/{node}/qemu/{vmid}/snapshot/{snapname}/rollback') or ''
        return self._post(f'/nodes/{node}/lxc/{vmid}/snapshot/{snapname}/rollback') or ''

    def vm_snapshot_delete(self, node: str, vm_type: str, vmid: int, snapname: str) -> str:
        """Supprime un snapshot. Renvoie le UPID."""
        if vm_type == 'qemu':
            return self._delete(f'/nodes/{node}/qemu/{vmid}/snapshot/{snapname}') or ''
        return self._delete(f'/nodes/{node}/lxc/{vmid}/snapshot/{snapname}') or ''

    # Backups VM / LXC
    def node_storages(self, node: str, content: str = 'backup') -> list:
        """Liste les storages d'un noeud qui supportent un type de contenu (backup par défaut)."""
        try:
            storages = self._get(f'/nodes/{node}/storage', {'content': content}) or []
            return [s for s in storages if s.get('active', 0) and s.get('enabled', 1)]
        except Exception:
            return []

    def list_vm_backups(self, node: str, storage: str, vmid: int) -> list:
        """Liste les backups vzdump d'une VM dans un storage."""
        try:
            items = self._get(
                f'/nodes/{node}/storage/{storage}/content',
                {'content': 'backup', 'vmid': vmid}
            ) or []
            return items
        except Exception:
            return []

    def create_backup(self, node: str, vmid: int, storage: str,
                      compress: str = 'zstd', mode: str = 'snapshot',
                      notes: str = '', remove: int = 0) -> str:
        """Lance un backup vzdump. Renvoie le UPID."""
        data: dict = {
            'vmid': vmid,
            'storage': storage,
            'compress': compress,
            'mode': mode,
            'remove': remove,
        }
        # notes-template est supporté depuis PVE 7.3 ; ignoré si absent du schéma
        if notes:
            data['notes-template'] = notes
        return self._post(f'/nodes/{node}/vzdump', data) or ''

    def restore_backup(self, node: str, vm_type: str, vmid: int,
                       archive: str, storage: str, unique: bool = False,
                       force: bool = False, start: bool = False) -> str:
        """
        Restaure un backup. Renvoie le UPID.

        Sans force, Proxmox refuse si le VMID existe déjà ; avec force, il l'écrase.
        """
        data: dict = {
            'vmid': vmid,
            'archive': archive,
            'storage': storage,
        }
        if force:
            data['force'] = 1
        if start:
            data['start'] = 1
        if unique:
            data['unique'] = 1
        if vm_type == 'qemu':
            return self._post(f'/nodes/{node}/qemu', data) or ''
        # LXC — restore flag
        data['restore'] = 1
        data['ostemplate'] = archive
        del data['archive']
        return self._post(f'/nodes/{node}/lxc', data) or ''

    def delete_backup(self, node: str, storage: str, volid: str) -> str:
        """Supprime un fichier de backup. Renvoie le UPID."""
        return self._delete(f'/nodes/{node}/storage/{storage}/content/{volid}') or ''

    # ── Disk resize ──────────────────────────────────────────────────────────

    def vm_resize_disk(self, node: str, vm_type: str, vmid: int,
                       disk: str, size: str) -> str:
        """Redimensionne un disque. size = '+10G' (ajout) ou '50G' (absolu pour LXC).
        Pour QEMU: PUT /nodes/{node}/qemu/{vmid}/resize
        Pour LXC:  PUT /nodes/{node}/lxc/{vmid}/resize"""
        data = {'disk': disk, 'size': size}
        if vm_type == 'qemu':
            return self._put(f'/nodes/{node}/qemu/{vmid}/resize', data) or ''
        return self._put(f'/nodes/{node}/lxc/{vmid}/resize', data) or ''

    # ── Tags ──────────────────────────────────────────────────────────────────

    def vm_get_tags(self, node: str, vm_type: str, vmid: int) -> list:
        """Récupère les tags d'une VM (PVE 7+). Retourne une liste de strings."""
        cfg = self.qemu_config(node, vmid) if vm_type == 'qemu' else self.lxc_config(node, vmid)
        tags_str = cfg.get('tags', '')
        return [t.strip() for t in tags_str.replace(';', ',').split(',') if t.strip()] if tags_str else []

    def vm_set_tags(self, node: str, vm_type: str, vmid: int, tags: list) -> None:
        """Définit les tags d'une VM. PVE utilise ';' comme séparateur."""
        tags_str = ';'.join(t.strip() for t in tags if t.strip())
        self.vm_config_update(node, vm_type, vmid, tags=tags_str)

    # ── RRD data ──────────────────────────────────────────────────────────────

    def node_rrddata(self, node: str, timeframe: str = 'hour',
                     cf: str = 'AVERAGE') -> list:
        """Données RRD d'un nœud. timeframe: hour|day|week|month|year."""
        return self._get(f'/nodes/{node}/rrddata',
                         {'timeframe': timeframe, 'cf': cf}) or []

    def vm_rrddata(self, node: str, vm_type: str, vmid: int,
                   timeframe: str = 'hour', cf: str = 'AVERAGE') -> list:
        """Données RRD d'une VM ou d'un container."""
        path = (f'/nodes/{node}/qemu/{vmid}/rrddata' if vm_type == 'qemu'
                else f'/nodes/{node}/lxc/{vmid}/rrddata')
        return self._get(path, {'timeframe': timeframe, 'cf': cf}) or []

    def node_rrddata_week(self, node: str) -> list:
        """RRD data sur 7 jours (timeframe=week) pour tendance."""
        return self.node_rrddata(node, timeframe='week', cf='AVERAGE')

    def node_rrddata_month(self, node: str) -> list:
        """RRD data sur 30 jours (timeframe=month)."""
        return self.node_rrddata(node, timeframe='month', cf='AVERAGE')

    # ── Cloud-init ───────────────────────────────────────────────────────────

    def vm_config(self, node: str, vm_type: str, vmid: int) -> Dict:
        """Récupère la configuration complète d'une VM (QEMU ou LXC)."""
        if vm_type == 'qemu':
            return self.qemu_config(node, vmid)
        return self.lxc_config(node, vmid)

    def vm_cloudinit_get(self, node: str, vmid: int) -> dict:
        """Récupère les paramètres cloud-init d'une VM QEMU."""
        config = self.vm_config(node, 'qemu', vmid)
        ci_fields = ['ciuser', 'cipassword', 'sshkeys', 'ipconfig0', 'ipconfig1',
                     'nameserver', 'searchdomain', 'cicustom']
        return {k: config.get(k, '') for k in ci_fields if k in config or k in ['ciuser', 'ipconfig0']}

    def vm_cloudinit_update(self, node: str, vmid: int, **fields) -> None:
        """Met à jour les paramètres cloud-init (même API que vm_config_update)."""
        self.vm_config_update(node, 'qemu', vmid, **fields)

    def vm_cloudinit_regenerate(self, node: str, vmid: int) -> str:
        """Force la régénération du CD cloud-init."""
        return self._post(f'/nodes/{node}/qemu/{vmid}/cloudinit', {})

    # ── Ceph ──────────────────────────────────────────────────────────────────

    def ceph_status(self, node: str) -> dict:
        return self._get(f'/nodes/{node}/ceph/status')

    def ceph_pools(self, node: str) -> list:
        try:
            pools = self._get(f'/nodes/{node}/ceph/pool')
        except PveApiError as e:
            if e.status not in (404, 501):
                raise
            pools = self._get(f'/nodes/{node}/ceph/pools')  # Proxmox 7.2 et antérieurs
        return [{
            'pool': p.get('pool_name'),
            'size': p.get('size'),
            'pg_num': p.get('pg_num'),
            'used': p.get('bytes_used', 0),
            'used_pct': p.get('percent_used', 0) * 100,  # Proxmox donne une fraction
        } for p in pools or []]

    def ceph_osds(self, node: str) -> list:
        """Les OSD, que Proxmox range dans un arbre : racine → hôtes → OSD."""
        osds = []

        def walk(item, host=''):
            if item.get('type') == 'osd':
                osds.append({
                    'id': int(item['id']),
                    'name': item.get('name') or f"osd.{item['id']}",
                    'host': item.get('host') or host,
                    'status': item.get('status', 'inconnu'),
                    'weight': item.get('crush_weight', 0),
                    'used_pct': item.get('percent_used', 0),
                })
            if item.get('type') == 'host':
                host = item.get('name', '')
            for child in item.get('children') or []:
                walk(child, host)

        walk((self._get(f'/nodes/{node}/ceph/osd') or {}).get('root') or {})
        return sorted(osds, key=lambda o: o['id'])

    def ceph_mon(self, node: str) -> list:
        return self._get(f'/nodes/{node}/ceph/mon')

    # ── ZFS ───────────────────────────────────────────────────────────────────

    def zfs_list(self, node: str) -> list:
        """Liste les pools ZFS du nœud."""
        return self._get(f'/nodes/{node}/disks/zfs')

    def zfs_pool_detail(self, node: str, name: str) -> dict:
        """Détail d'un pool ZFS."""
        return self._get(f'/nodes/{node}/disks/zfs/{name}')

    # ── Config update ─────────────────────────────────────────────────────────

    def vm_config_update(self, node: str, vm_type: str, vmid: int,
                         **fields) -> None:
        """Met à jour la configuration d'une VM ou d'un container (hot-plug si possible)."""
        path = (f'/nodes/{node}/qemu/{vmid}/config' if vm_type == 'qemu'
                else f'/nodes/{node}/lxc/{vmid}/config')
        self._put(path, {k: v for k, v in fields.items() if v is not None})

    # ── Firewall ──────────────────────────────────────────────────────────────

    def firewall_rules(self, node: str, vm_type: str, vmid: int) -> list:
        path = (f'/nodes/{node}/qemu/{vmid}/firewall/rules' if vm_type == 'qemu'
                else f'/nodes/{node}/lxc/{vmid}/firewall/rules')
        return self._get(path) or []

    def firewall_rule_create(self, node: str, vm_type: str, vmid: int,
                             rule: Dict) -> None:
        path = (f'/nodes/{node}/qemu/{vmid}/firewall/rules' if vm_type == 'qemu'
                else f'/nodes/{node}/lxc/{vmid}/firewall/rules')
        self._post(path, rule)

    def firewall_rule_update(self, node: str, vm_type: str, vmid: int,
                             pos: int, rule: Dict) -> None:
        path = (f'/nodes/{node}/qemu/{vmid}/firewall/rules/{pos}' if vm_type == 'qemu'
                else f'/nodes/{node}/lxc/{vmid}/firewall/rules/{pos}')
        self._put(path, rule)

    def firewall_rule_delete(self, node: str, vm_type: str, vmid: int,
                             pos: int) -> None:
        path = (f'/nodes/{node}/qemu/{vmid}/firewall/rules/{pos}' if vm_type == 'qemu'
                else f'/nodes/{node}/lxc/{vmid}/firewall/rules/{pos}')
        self._delete(path)

    def firewall_options(self, node: str, vm_type: str, vmid: int) -> Dict:
        path = (f'/nodes/{node}/qemu/{vmid}/firewall/options' if vm_type == 'qemu'
                else f'/nodes/{node}/lxc/{vmid}/firewall/options')
        return self._get(path) or {}

    def firewall_options_update(self, node: str, vm_type: str, vmid: int,
                                **opts) -> None:
        path = (f'/nodes/{node}/qemu/{vmid}/firewall/options' if vm_type == 'qemu'
                else f'/nodes/{node}/lxc/{vmid}/firewall/options')
        self._put(path, opts)

    def cluster_firewall_rules(self) -> list:
        try:
            return self._get('/cluster/firewall/rules') or []
        except PveApiError:
            return []

    def node_firewall_rules(self, node: str) -> list:
        try:
            return self._get(f'/nodes/{node}/firewall/rules') or []
        except PveApiError:
            return []

    # ── Users / Access ────────────────────────────────────────────────────────

    def users_list(self) -> list:
        return self._get('/access/users', {'full': 1}) or []

    def user_create(self, userid: str, password: str = '',
                    comment: str = '', enable: bool = True,
                    groups: list = None) -> None:
        data: Dict = {'userid': userid, 'enable': 1 if enable else 0}
        if password: data['password'] = password
        if comment:  data['comment']  = comment
        if groups:   data['groups']   = ','.join(groups)
        self._post('/access/users', data)

    def user_update(self, userid: str, **fields) -> None:
        self._put(f'/access/users/{userid}',
                  {k: v for k, v in fields.items() if v is not None})

    def user_delete(self, userid: str) -> None:
        self._delete(f'/access/users/{userid}')

    def user_change_password(self, userid: str, password: str) -> None:
        self._put('/access/password', {'userid': userid, 'password': password})

    def roles_list(self) -> list:
        return self._get('/access/roles') or []

    def acl_list(self) -> list:
        return self._get('/access/acl') or []

    def acl_update(self, path: str, role: str, users: list = None,
                   groups: list = None, propagate: bool = True,
                   delete: bool = False) -> None:
        data: Dict = {
            'path': path, 'roles': role,
            'propagate': 1 if propagate else 0,
            'delete':    1 if delete    else 0,
        }
        if users:  data['users']  = ','.join(users)
        if groups: data['groups'] = ','.join(groups)
        self._put('/access/acl', data)

    def user_tokens(self, userid: str) -> list:
        try:
            return self._get(f'/access/users/{userid}/token') or []
        except PveApiError:
            return []

    def user_token_create(self, userid: str, tokenid: str,
                          comment: str = '', expire: int = 0) -> Dict:
        data: Dict = {'expire': expire}
        if comment: data['comment'] = comment
        return self._post(f'/access/users/{userid}/token/{tokenid}', data) or {}

    def user_token_delete(self, userid: str, tokenid: str) -> None:
        self._delete(f'/access/users/{userid}/token/{tokenid}')

    def groups_list(self) -> list:
        return self._get('/access/groups') or []

    # ── Provision VM / LXC ───────────────────────────────────────────────────

    def provision_resources(self, node: str) -> Dict:
        """
        Images, stockages et ponts réseau utilisables sur un nœud.
        Ce qui n'a pas pu être lu est signalé dans « errors ».
        """
        isos, templates, bridges, errors = [], [], [], []
        storages = [s for s in self._get(f'/nodes/{node}/storage') or []
                    if s.get('active') and s.get('enabled', 1)]
        for st in storages:
            for content, found in (('iso', isos), ('vztmpl', templates)):
                if content not in st.get('content', '').split(','):
                    continue
                try:
                    items = self.storage_content(node, st['storage'], content)
                except Exception as e:
                    errors.append(f"{st['storage']} : {e}")
                    continue
                found += [{'volid': i['volid'], 'name': i['volid'].split('/')[-1],
                           'size': i.get('size', 0), 'storage': st['storage']} for i in items]
        try:
            bridges = [{'iface': n['iface'], 'active': bool(n.get('active'))}
                       for n in self._get(f'/nodes/{node}/network', {'type': 'any_bridge'}) or []]
        except Exception as e:
            errors.append(f'réseau : {e}')
        return {
            'isos': isos, 'templates': templates, 'bridges': bridges, 'errors': errors,
            'storages': [{k: s.get(k) for k in ('storage', 'type', 'content', 'avail')}
                         for s in storages],
        }

    @staticmethod
    def _gigabytes(size) -> int:
        """Proxmox veut un nombre de Go sans unité : « 20G » → 20."""
        return int(str(size).strip().rstrip('Gg'))

    def create_vm(self, node: str, vmid: int, name: str,
                  memory: int, cores: int, disk_size,
                  storage: str, iso: str, bridge: str,
                  cpu: str = 'kvm64', start_after: bool = False, vlan: int = None) -> str:
        """Crée une VM QEMU. Renvoie l'UPID de la tâche."""
        data: Dict = {
            'vmid': vmid,
            'name': name,
            'memory': memory,
            'cores': cores,
            'cpu': cpu,
            'scsi0': f'{storage}:{self._gigabytes(disk_size)}',
            'scsihw': 'virtio-scsi-pci',
            'ide2': f'{iso},media=cdrom',
            'net0': f'virtio,bridge={bridge}' + (f',tag={vlan}' if vlan else ''),
            'ostype': 'l26',
            # Le disque, vide, cède la place au CD ; une fois installé, il démarre
            'boot': 'order=scsi0;ide2',
        }
        if start_after:
            data['start'] = 1  # Proxmox démarre lui-même, une fois la création finie
        return self._post(f'/nodes/{node}/qemu', data) or ''

    def create_lxc(self, node: str, vmid: int, hostname: str,
                   memory: int, swap: int, disk,
                   storage: str, ostemplate: str, password: str,
                   bridge: str, start_after: bool = False, cores: int = 1,
                   vlan: int = None, ip: str = 'dhcp', gateway: str = '') -> str:
        """Crée un conteneur LXC non privilégié. Renvoie l'UPID de la tâche."""
        net0 = f'name=eth0,bridge={bridge},ip={ip}'
        if gateway:
            net0 += f',gw={gateway}'
        if vlan:
            net0 += f',tag={vlan}'
        data: Dict = {
            'vmid': vmid,
            'hostname': hostname,
            'memory': memory,
            'swap': swap,
            'cores': cores,
            'rootfs': f'{storage}:{self._gigabytes(disk)}',
            'ostemplate': ostemplate,
            'password': password,
            'unprivileged': 1,
            'net0': net0,
        }
        if start_after:
            data['start'] = 1  # Proxmox démarre lui-même, une fois la création finie
        return self._post(f'/nodes/{node}/lxc', data) or ''

    # ── Réseau VM / nœud ─────────────────────────────────────────────────────

    def node_networks(self, node: str) -> list:
        """Liste toutes les interfaces réseau d'un nœud."""
        return self._get(f'/nodes/{node}/network') or []

    def vm_networks(self, node: str, vm_type: str, vmid: int) -> list:
        """
        Retourne les interfaces réseau d'une VM ou container.
        Extrait net0, net1… de la configuration.
        """
        cfg = self.qemu_config(node, vmid) if vm_type == 'qemu' else self.lxc_config(node, vmid)
        result = []
        for key in sorted((k for k in cfg if re.fullmatch(r'net\d+', k)), key=lambda k: int(k[3:])):
            # qemu : « virtio=AA:BB…,bridge=vmbr0 » ; lxc : « name=eth0,bridge=vmbr0,hwaddr=AA:BB… »
            opts = dict(p.partition('=')[::2] for p in str(cfg[key]).split(','))
            model = next(iter(opts), '') if vm_type == 'qemu' else opts.get('type', 'veth')
            result.append({
                'key': key,
                'model': model,
                'mac': opts.get(model, '') if vm_type == 'qemu' else opts.get('hwaddr', ''),
                'bridge': opts.get('bridge', ''),
                'raw': str(cfg[key]),
            })
        return result

    # ── Pools Proxmox ─────────────────────────────────────────────────────────

    def pools_list(self) -> list:
        """Liste tous les pools Proxmox."""
        return self._get('/pools') or []

    def pool_create(self, poolid: str, comment: str = '') -> None:
        """Crée un pool Proxmox."""
        data: Dict = {'poolid': poolid}
        if comment:
            data['comment'] = comment
        self._post('/pools', data)

    def pool_delete(self, poolid: str) -> None:
        """Supprime un pool Proxmox."""
        self._delete(f'/pools/{poolid}')

    def pool_update(self, poolid: str,
                    vms_add: list = None,
                    vms_del: list = None) -> None:
        """
        Met à jour les membres d'un pool.
        vms_add / vms_del : listes d'entiers (vmid).
        """
        data: Dict = {}
        if vms_add:
            data['vms'] = ','.join(str(v) for v in vms_add)
        if vms_del:
            data['delete'] = 1
            data['vms'] = ','.join(str(v) for v in vms_del)
        if data:
            self._put(f'/pools/{poolid}', data)

    # ── SDN
    def sdn_vnets(self) -> list:
        try:
            return self._get('/cluster/sdn/vnets') or []
        except PveApiError:
            return []

    # ── Utilitaires ───────────────────────────────────────────────────────────

    def migration_host(self, node: str) -> str:
        """
        Adresse où envoyer une VM pour qu'elle arrive sur ce nœud : Proxmox la
        place sur le nœud qui reçoit la connexion.
        """
        entry = next((n for n in self.cluster_status()
                      if n.get('type') == 'node' and n.get('name') == node), None)
        if entry is None:
            raise ValueError(f'Nœud {node} introuvable sur la destination')
        if not entry.get('online'):
            raise ValueError(f'Nœud {node} éteint')
        if entry.get('local'):
            return self.host
        if not entry.get('ip'):
            raise ValueError(f'Adresse du nœud {node} inconnue')
        return entry['ip']

    def get_tls_fingerprint(self, host: str = None) -> Optional[str]:
        """Empreinte SHA-256 du certificat TLS d'un nœud (par défaut, celui de ce client)."""
        host = host or self.host
        try:
            ctx = ssl.create_default_context()
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
            with socket.create_connection((host, self.port), timeout=5) as raw:
                with ctx.wrap_socket(raw, server_hostname=host) as s:
                    der = s.getpeercert(binary_form=True)
                    h = hashlib.sha256(der).hexdigest()
                    return ':'.join(h[i:i+2].upper() for i in range(0, len(h), 2))
        except Exception as e:
            logger.debug(f'[fingerprint] {host}: {e}')
            return None

    def has_api_token(self) -> bool:
        return bool(self._token_id and self._token_secret)

    def build_target_endpoint(self, fingerprint: str, host: str) -> str:
        """Construit la chaîne target-endpoint pour remote_migrate."""
        if not self.has_api_token():
            raise ValueError("Proxmox demande un jeton d'API sur le cluster de destination, pas un mot de passe")
        return (f'apitoken=PVEAPIToken={self._token_id}={self._token_secret}'
                f',host={host},port={self.port},fingerprint={fingerprint}')

    def node_pci_list(self, node: str) -> list:
        """Liste les devices PCI/PCIe du nœud (pour GPU passthrough)."""
        return self._get(f'/nodes/{node}/hardware/pci') or []

    def sdn_zones(self) -> list:
        """Liste les zones SDN du cluster."""
        try:
            return self._get('/cluster/sdn/zones') or []
        except Exception:
            return []

    def sdn_vnet_create(self, vnet_id: str, zone: str, **opts) -> None:
        """Crée un VNet SDN."""
        data = {'vnet': vnet_id, 'zone': zone, **opts}
        self._post('/cluster/sdn/vnets', data)

    def sdn_vnet_delete(self, vnet_id: str) -> None:
        """Supprime un VNet SDN."""
        self._delete(f'/cluster/sdn/vnets/{vnet_id}')

    def qemu_migrate_check(self, node: str, vmid: int, target: str) -> dict:
        """Vérifie si une migration est possible (préconditions)."""
        try:
            return self._get(f'/nodes/{node}/qemu/{vmid}/migrate', {'target': target}) or {}
        except Exception as e:
            return {'error': str(e)}

    def lxc_migrate_check(self, node: str, vmid: int, target: str) -> dict:
        """Vérifie les préconditions de migration LXC."""
        try:
            return self._get(f'/nodes/{node}/lxc/{vmid}/migrate', {'target': target}) or {}
        except Exception as e:
            return {'error': str(e)}

    def ping(self) -> Tuple[bool, str]:
        """Vérifie la connectivité et l'auth. Renvoie (ok, message)."""
        try:
            v = self.version()
            return True, f"PVE {v.get('version', '?')}"
        except PveAuthError as e:
            return False, f'Auth error: {e}'
        except PveApiError as e:
            return False, f'API error {e.status}: {e}'
        except Exception as e:
            return False, str(e)

    def get_type(self) -> str:
        return 'proxmox'

    def vms(self) -> list:
        """Liste toutes les VMs/containers via cluster_resources. Interface BaseHypervisorClient."""
        resources = self.cluster_resources()
        result = []
        for r in resources:
            if r.get('type') not in ('qemu', 'lxc'):
                continue
            result.append({
                'vmid':   r.get('vmid'),
                'name':   r.get('name') or f"{r.get('type')}{r.get('vmid')}",
                'status': r.get('status'),
                'cpu':    r.get('cpu', 0),
                'mem':    r.get('mem', 0),
                'maxmem': r.get('maxmem', 1),
                'node':   r.get('node'),
                'type':   r.get('type'),
            })
        return result

    def vm_status(self, node: str, vm_type: str, vmid: Any) -> dict:
        """Retourne le statut courant d'une VM/container. Interface BaseHypervisorClient."""
        try:
            if vm_type == 'qemu':
                data = self.qemu_status(node, int(vmid))
            else:
                data = self.lxc_status(node, int(vmid))
            return {
                'status': data.get('status'),
                'cpu':    data.get('cpu', 0),
                'mem':    data.get('mem', 0),
                'maxmem': data.get('maxmem', 1),
                'uptime': data.get('uptime', 0),
            }
        except Exception as e:
            return {'status': 'unknown', 'error': str(e)}
