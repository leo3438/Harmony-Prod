# -*- coding: utf-8 -*-
"""
Harmony — création de VM et de conteneurs.

GET  /api/clusters/<cid>/provision/resources?node   images, stockages, ponts, VMID libre
POST /api/clusters/<cid>/provision                  lance la création, renvoie l'UPID

L'UPID dit seulement que Proxmox a démarré la tâche.
"""

import ipaddress
import logging
import re

from flask import Blueprint, jsonify, request

from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.api.provision')
bp = Blueprint('provision', __name__, url_prefix='/api/clusters')

IMAGE_KIND = {'qemu': 'iso', 'lxc': 'vztmpl'}
PASSWORD_MIN = 5   # imposé par Proxmox

# Ces valeurs entrent dans des chaînes « a=b,c=d » : une virgule ajouterait une option
NAME = re.compile(r'[A-Za-z0-9]([A-Za-z0-9.-]{0,61}[A-Za-z0-9])?')
IDENT = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]*')
VOLID = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]*:(iso|vztmpl)/[^,/]+')


class Invalid(ValueError):
    """Demande refusée avant d'appeler Proxmox."""


def _client(cluster_id):
    client = mgr.get(cluster_id)
    if client is None:
        return None, (jsonify({'error': 'Cluster non connecté'}), 404)
    if client.get_type() != 'proxmox':
        return None, (jsonify({'error': 'Création possible uniquement sur Proxmox'}), 400)
    return client, None


def _text(body, key, label, pattern):
    value = body.get(key)
    if not isinstance(value, str) or not pattern.fullmatch(value):
        raise Invalid(f'{label} invalide')
    return value


def _number(body, key, label, low, high):
    value = body.get(key)
    if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
        raise Invalid(f'{label} : nombre attendu entre {low} et {high}')
    return value


def _address(body):
    """(ip, passerelle) d'un conteneur."""
    ip, gateway = body.get('ip') or 'dhcp', body.get('gateway') or ''
    if ip == 'dhcp':
        return ip, ''
    try:
        if '/' not in ip:
            raise ValueError
        ipaddress.IPv4Interface(ip)
    except ValueError:
        raise Invalid('Adresse IP invalide (exemple : 10.0.0.5/24)') from None
    try:
        if gateway:
            ipaddress.IPv4Address(gateway)
    except ValueError:
        raise Invalid('Passerelle invalide') from None
    return ip, gateway


def _parse(body):
    """(type, paramètres du client Proxmox)"""
    vm_type = body.get('type')
    if vm_type not in IMAGE_KIND:
        raise Invalid('Type invalide')
    image = _text(body, 'image', 'Image', VOLID)
    if f':{IMAGE_KIND[vm_type]}/' not in image:
        raise Invalid('Image invalide pour ce type de machine')
    params = {
        'node': _text(body, 'node', 'Nœud', IDENT),
        'vmid': _number(body, 'vmid', 'VMID', 100, 999_999_999),
        'memory': _number(body, 'memory', 'Mémoire', 16, 16_777_216),
        'cores': _number(body, 'cores', 'Processeurs', 1, 512),
        'storage': _text(body, 'storage', 'Stockage', IDENT),
        'bridge': _text(body, 'bridge', 'Pont réseau', IDENT),
        'vlan': _number(body, 'vlan', 'VLAN', 1, 4094) if body.get('vlan') is not None else None,
        'start_after': body.get('start') is True,
    }
    name = _text(body, 'name', 'Nom', NAME)
    disk = _number(body, 'disk', 'Disque', 1, 131_072)
    if vm_type == 'qemu':
        return vm_type, {**params, 'name': name, 'disk_size': disk, 'iso': image}
    password = body.get('password')
    if not isinstance(password, str) or len(password) < PASSWORD_MIN:
        raise Invalid(f'Mot de passe root : {PASSWORD_MIN} caractères minimum')
    ip, gateway = _address(body)
    return vm_type, {**params, 'hostname': name, 'disk': disk, 'ostemplate': image,
                     'swap': 512, 'password': password, 'ip': ip, 'gateway': gateway}


@bp.route('/<cluster_id>/provision/resources', methods=['GET'])
def get_resources(cluster_id: str):
    client, err = _client(cluster_id)
    if err:
        return err
    try:
        node = _text(request.args, 'node', 'Nœud', IDENT)
        return jsonify({**client.provision_resources(node), 'next_vmid': client.qemu_next_id()})
    except Invalid as e:
        return jsonify({'error': str(e)}), 400
    except Exception as e:
        return jsonify({'error': str(e)}), 502


@bp.route('/<cluster_id>/provision', methods=['POST'])
def create(cluster_id: str):
    client, err = _client(cluster_id)
    if err:
        return err
    body = request.get_json(silent=True)
    try:
        vm_type, params = _parse(body if isinstance(body, dict) else {})
        upid = (client.create_vm if vm_type == 'qemu' else client.create_lxc)(**params)
    except Invalid as e:
        return jsonify({'error': str(e)}), 400
    except Exception as e:
        logger.warning('[provision] %s : %s', cluster_id, e)
        return jsonify({'error': str(e)}), 502
    logger.info('[provision] %s %s@%s', vm_type, params['vmid'], params['node'])
    return jsonify({'upid': upid}), 202
