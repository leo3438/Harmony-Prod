# -*- coding: utf-8 -*-
"""Client XML-RPC pour pfSense."""
import ssl
import logging
import xmlrpc.client
from typing import Optional

logger = logging.getLogger('harmony.pfsense')


class _UnverifiedTransport(xmlrpc.client.SafeTransport):
    """Transport HTTPS sans vérification SSL."""
    def make_connection(self, host):
        self._connection = (host, None)
        import http.client
        return http.client.HTTPSConnection(host, context=ssl._create_unverified_context())


class PfSenseClient:
    def __init__(self, host: str, user: str, password: str,
                 port: int = 443, verify_ssl: bool = False):
        self.host = host
        self.port = port
        self.user = user
        self.password = password
        self.base_url = f"https://{host}:{port}/xmlrpc.php"
        transport = None if verify_ssl else _UnverifiedTransport()
        self._proxy = xmlrpc.client.ServerProxy(self.base_url, transport=transport, allow_none=True)

    def _call(self, method: str, *args):
        """Appel XML-RPC avec authentification pfSense."""
        try:
            fn = getattr(self._proxy, method)
            return fn(self.user, self.password, *args)
        except Exception as e:
            logger.warning(f'[pfsense] _call {method}: {e}')
            raise

    def test_connection(self) -> tuple:
        """Test la connexion, retourne (success, message)."""
        try:
            result = self._call('pfsense.host_firmware_version')
            if isinstance(result, dict):
                return True, f"pfSense {result.get('version', 'unknown')}"
            return True, "Connexion réussie"
        except Exception as e:
            return False, str(e)

    def get_system_info(self) -> dict:
        """Retourne les informations système pfSense."""
        try:
            info = self._call('pfsense.host_firmware_version')
            if not isinstance(info, dict):
                info = {}
            return {
                'hostname': info.get('hostname', self.host),
                'version': info.get('version', 'unknown'),
                'uptime': info.get('uptime', '—'),
                'cpu_load': info.get('load_average', '—'),
            }
        except Exception as e:
            logger.warning(f'[pfsense] get_system_info: {e}')
            return {'hostname': self.host, 'version': 'unknown', 'uptime': '—', 'cpu_load': '—'}

    def get_interfaces(self) -> list:
        """Retourne la liste des interfaces réseau."""
        try:
            result = self._call('pfsense.get_configuration_file', 'interfaces')
            if not isinstance(result, dict):
                return []
            ifaces = []
            for name, data in result.items():
                if not isinstance(data, dict):
                    continue
                iface_type = 'wan' if name == 'wan' else ('lan' if name == 'lan' else 'opt')
                ifaces.append({
                    'name': data.get('if', name),
                    'descr': data.get('descr', name.upper()),
                    'ipaddr': data.get('ipaddr', ''),
                    'subnet': data.get('subnet', ''),
                    'status': 'up',
                    'type': iface_type,
                })
            return ifaces
        except Exception as e:
            logger.warning(f'[pfsense] get_interfaces: {e}')
            return []

    def get_firewall_rules(self) -> list:
        """Retourne les règles firewall."""
        try:
            result = self._call('pfsense.get_configuration_file', 'filter')
            if not isinstance(result, dict):
                return []
            rules_raw = result.get('rule', [])
            if not isinstance(rules_raw, list):
                rules_raw = [rules_raw]
            rules = []
            for r in rules_raw:
                if not isinstance(r, dict):
                    continue
                rules.append({
                    'tracker': r.get('tracker', ''),
                    'interface': r.get('interface', ''),
                    'action': r.get('type', 'pass'),
                    'protocol': r.get('protocol', 'any'),
                    'src': r.get('source', {}).get('any', '') or r.get('source', {}).get('address', 'any'),
                    'dst': r.get('destination', {}).get('any', '') or r.get('destination', {}).get('address', 'any'),
                    'dst_port': r.get('destination', {}).get('port', ''),
                    'descr': r.get('descr', ''),
                    'enabled': r.get('disabled', '') == '',
                })
            return rules
        except Exception as e:
            logger.warning(f'[pfsense] get_firewall_rules: {e}')
            return []

    def create_firewall_rule(self, rule: dict) -> bool:
        """Ajoute une règle firewall."""
        try:
            self._call('pfsense.add_firewall_rule', rule)
            return True
        except Exception as e:
            logger.warning(f'[pfsense] create_firewall_rule: {e}')
            return False

    def delete_firewall_rule(self, tracker: str) -> bool:
        """Supprime une règle par tracker ID."""
        try:
            self._call('pfsense.delete_firewall_rule', tracker)
            return True
        except Exception as e:
            logger.warning(f'[pfsense] delete_firewall_rule: {e}')
            return False

    def get_dhcp_leases(self) -> list:
        """Retourne les baux DHCP actifs."""
        try:
            result = self._call('pfsense.get_dhcp_leases')
            if not isinstance(result, list):
                return []
            return [
                {
                    'ip': l.get('ip', ''),
                    'mac': l.get('mac', ''),
                    'hostname': l.get('hostname', ''),
                    'starts': l.get('start', ''),
                    'ends': l.get('end', ''),
                }
                for l in result if isinstance(l, dict)
            ]
        except Exception as e:
            logger.warning(f'[pfsense] get_dhcp_leases: {e}')
            return []

    def get_routes(self) -> list:
        """Retourne la table de routage."""
        try:
            result = self._call('pfsense.get_routes')
            if not isinstance(result, list):
                return []
            return [
                {
                    'destination': r.get('network', ''),
                    'gateway': r.get('gateway', ''),
                    'interface': r.get('interface', ''),
                }
                for r in result if isinstance(r, dict)
            ]
        except Exception as e:
            logger.warning(f'[pfsense] get_routes: {e}')
            return []
