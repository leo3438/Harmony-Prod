# -*- coding: utf-8 -*-
"""
ArmonyProx — plugin AWS EC2.

Utilise boto3 pour interagir avec les instances EC2.
Dépendance : boto3>=1.35.0
Credentials stockés dans username (access_key_id) et password (secret_access_key).
"""

import logging
from typing import Any

from armony.plugins.base import BaseHypervisorClient

logger = logging.getLogger('armony.plugin.aws')

# Mapping états EC2 → statut normalisé
_STATE_MAP = {
    'pending':       'running',
    'running':       'running',
    'stopping':      'stopped',
    'stopped':       'stopped',
    'shutting-down': 'stopped',
    'terminated':    'stopped',
}

# Mapping actions ArmonyProx → méthodes boto3 EC2
_ACTION_MAP = {
    'start':    'start_instances',
    'stop':     'stop_instances',
    'shutdown': 'stop_instances',
    'reboot':   'reboot_instances',
    'reset':    'reboot_instances',
}


class AWSClient(BaseHypervisorClient):
    """
    Client AWS EC2 via boto3.
    access_key_id  → stocké dans username
    secret_access_key → stocké dans password
    """

    def __init__(self, access_key_id: str, secret_access_key: str,
                 region: str = 'eu-west-1', timeout: int = 30):
        self.access_key_id = access_key_id
        self.secret_access_key = secret_access_key
        self.region = region
        self.timeout = timeout
        self._ec2 = None

    def _get_ec2(self):
        """Retourne le client boto3 EC2, initialisé si besoin."""
        if self._ec2 is None:
            try:
                import boto3
            except ImportError:
                raise RuntimeError('boto3 requis pour le plugin AWS (pip install boto3)')
            self._ec2 = boto3.client(
                'ec2',
                region_name=self.region,
                aws_access_key_id=self.access_key_id,
                aws_secret_access_key=self.secret_access_key,
            )
        return self._ec2

    def _get_instance_name(self, instance: dict) -> str:
        """Extrait le tag Name d'une instance, ou retourne l'instance_id."""
        for tag in instance.get('Tags', []):
            if tag.get('Key') == 'Name':
                return tag.get('Value', '')
        return instance.get('InstanceId', '')

    # ── Interface BaseHypervisorClient ────────────────────────────────────────

    def get_type(self) -> str:
        return 'aws'

    def ping(self) -> tuple[bool, str]:
        try:
            ec2 = self._get_ec2()
            resp = ec2.describe_regions(RegionNames=[self.region])
            regions = resp.get('Regions', [])
            return True, f'AWS EC2 OK (region: {self.region}, {len(regions)} région(s))'
        except Exception as e:
            return False, f'AWS EC2 error: {e}'

    def nodes(self) -> list[dict]:
        """Retourne les Availability Zones de la région comme nœuds."""
        try:
            ec2 = self._get_ec2()
            resp = ec2.describe_availability_zones(
                Filters=[{'Name': 'region-name', 'Values': [self.region]},
                         {'Name': 'state', 'Values': ['available']}]
            )
            azs = resp.get('AvailabilityZones', [])
            result = []
            for az in azs:
                az_name = az.get('ZoneName', '')
                result.append({
                    'id':     az_name,
                    'name':   az_name,
                    'status': 'online' if az.get('State') == 'available' else 'offline',
                    'cpu':    0,
                    'maxcpu': 0,
                    'mem':    0,
                    'maxmem': 0,
                })
            return result
        except Exception as e:
            logger.warning(f'[aws] nodes() failed: {e}')
            return [{'id': self.region, 'name': self.region, 'status': 'unknown',
                     'cpu': 0, 'maxcpu': 0, 'mem': 0, 'maxmem': 0}]

    def vms(self) -> list[dict]:
        """Liste toutes les instances EC2 de la région."""
        try:
            ec2 = self._get_ec2()
            paginator = ec2.get_paginator('describe_instances')
            result = []
            for page in paginator.paginate():
                for reservation in page.get('Reservations', []):
                    for instance in reservation.get('Instances', []):
                        instance_id = instance.get('InstanceId', '')
                        state = instance.get('State', {}).get('Name', 'stopped')
                        status = _STATE_MAP.get(state, state)
                        az = instance.get('Placement', {}).get('AvailabilityZone', self.region)
                        name = self._get_instance_name(instance)
                        # Mémoire non disponible directement via describe_instances
                        result.append({
                            'vmid':   instance_id,
                            'name':   name or instance_id,
                            'status': status,
                            'cpu':    0,
                            'mem':    0,
                            'maxmem': 0,
                            'node':   az,
                            'type':   'qemu',
                        })
            return result
        except Exception as e:
            logger.warning(f'[aws] vms() failed: {e}')
            return []

    def vm_action(self, node: str, vm_type: str, vmid: Any, action: str) -> dict:
        """Exécute une action de cycle de vie sur une instance EC2."""
        boto_method = _ACTION_MAP.get(action)
        if not boto_method:
            raise ValueError(f'Action inconnue pour AWS EC2: {action}')
        try:
            ec2 = self._get_ec2()
            method = getattr(ec2, boto_method)
            method(InstanceIds=[str(vmid)])
            return {'status': 'ok', 'action': action, 'vmid': vmid}
        except Exception as e:
            raise RuntimeError(f'AWS EC2 vm_action {action} sur {vmid} échouée: {e}') from e

    def vm_status(self, node: str, vm_type: str, vmid: Any) -> dict:
        """Retourne le statut d'une instance EC2."""
        try:
            ec2 = self._get_ec2()
            resp = ec2.describe_instances(InstanceIds=[str(vmid)])
            reservations = resp.get('Reservations', [])
            if not reservations:
                return {'status': 'unknown'}
            instance = reservations[0].get('Instances', [{}])[0]
            state = instance.get('State', {}).get('Name', 'stopped')
            status = _STATE_MAP.get(state, state)
            return {
                'status': status,
                'cpu':    0,
                'mem':    0,
                'maxmem': 0,
                'uptime': 0,
            }
        except Exception as e:
            return {'status': 'unknown', 'error': str(e)}
