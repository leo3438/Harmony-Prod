# -*- coding: utf-8 -*-
"""
Harmony — API gestion des clusters Proxmox.

GET  /api/clusters               liste des clusters enregistrés + statut
POST /api/clusters               ajouter un cluster
GET  /api/clusters/<id>          détail + noeuds
PUT  /api/clusters/<id>          mettre à jour
DELETE /api/clusters/<id>        supprimer
POST /api/clusters/<id>/ping     tester la connexion
"""

import uuid
import logging
from flask import Blueprint, jsonify, request

from harmony import db
from harmony.proxmox import ProxmoxClient, PveAuthError, PveApiError
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.api.clusters')
bp = Blueprint('clusters', __name__, url_prefix='/api/clusters')


def _make_client(conf: dict):
    cluster_type = conf.get('type', 'proxmox')
    creds = conf.get('credentials', {})

    if cluster_type == 'proxmox':
        return ProxmoxClient(
            host=conf['host'],
            port=conf.get('port', 8006),
            token_id=creds.get('token_id'),
            token_secret=creds.get('token_secret'),
            username=creds.get('username'),
            password=creds.get('password'),
            verify_ssl=conf.get('verify_ssl', False),
        )
    elif cluster_type == 'vmware':
        from harmony.plugins.vmware import VMwareClient
        return VMwareClient(
            conf['host'], conf.get('port', 443),
            creds.get('username', conf.get('username', '')),
            creds.get('password', conf.get('password', '')),
            verify_ssl=conf.get('verify_ssl', False),
        )
    elif cluster_type == 'libvirt':
        from harmony.plugins.libvirt_plugin import LibvirtClient
        return LibvirtClient(
            conf['host'],
            creds.get('username', conf.get('username', 'root')),
            creds.get('ssh_key', conf.get('ssh_key')),
            creds.get('password', conf.get('password')),
        )
    elif cluster_type == 'xcpng':
        from harmony.plugins.xcpng import XCPNGClient
        return XCPNGClient(
            conf['host'],
            creds.get('username', conf.get('username', 'root')),
            creds.get('password', conf.get('password', '')),
            verify_ssl=conf.get('verify_ssl', False),
        )
    elif cluster_type == 'hyperv':
        from harmony.plugins.hyperv import HyperVClient
        return HyperVClient(
            conf['host'],
            creds.get('username', conf.get('username', '')),
            creds.get('password', conf.get('password', '')),
        )
    elif cluster_type == 'docker':
        from harmony.plugins.docker_plugin import DockerClient
        return DockerClient(
            conf['host'], conf.get('port', 2376),
            tls=conf.get('tls', False),
        )
    elif cluster_type == 'aws':
        from harmony.plugins.aws_plugin import AWSClient
        return AWSClient(
            creds.get('username', conf.get('username', '')),   # access_key_id
            creds.get('password', conf.get('password', '')),   # secret_access_key
            conf.get('region', 'eu-west-1'),
        )
    else:
        raise ValueError(f"Type d'hyperviseur inconnu: {cluster_type}")


def _cluster_status(conf: dict) -> dict:
    client = mgr.get(conf['id'])
    if not client:
        client = _make_client(conf)
    ok, msg = client.ping()
    return {
        'id':     conf['id'],
        'name':   conf['name'],
        'host':   conf['host'],
        'port':   conf.get('port', 8006),
        'type':   conf.get('type', 'proxmox'),
        'status': 'connected' if ok else 'error',
        'status_msg': msg,
    }


def _enrich(conf: dict) -> dict:
    status = _cluster_status(conf)
    if status['status'] == 'connected':
        client = mgr.get(conf['id'])
        if not client:
            client = _make_client(conf)
            mgr.register(conf['id'], client)
        cluster_type = conf.get('type', 'proxmox')
        try:
            if cluster_type == 'proxmox':
                # Proxmox : utiliser cluster_resources() pour des comptages précis
                resources = client.cluster_resources()
                status['node_count'] = len([r for r in resources if r.get('type') == 'node'])
                status['vm_count']   = len([r for r in resources if r.get('type') == 'qemu'])
                status['ct_count']   = len([r for r in resources if r.get('type') == 'lxc'])
            else:
                # Plugins génériques : utiliser l'interface commune
                nodes = client.nodes()
                vms = client.vms()
                status['node_count'] = len(nodes)
                status['vm_count']   = len(vms)
                status['ct_count']   = 0
        except Exception:
            status['node_count'] = status['vm_count'] = status['ct_count'] = None
    return status


@bp.route('', methods=['GET'])
def list_clusters():
    clusters = db.load_all_clusters()
    result = []
    for c in clusters:
        try:
            result.append(_enrich(c))
        except Exception as e:
            result.append({'id': c['id'], 'name': c['name'], 'host': c['host'],
                           'status': 'error', 'status_msg': str(e)})
    return jsonify(result)


@bp.route('', methods=['POST'])
def add_cluster():
    body = request.get_json(silent=True) or {}
    name = body.get('name', '').strip()
    host = body.get('host', '').strip()
    if not name or not host:
        return jsonify({'error': 'name et host requis'}), 400

    cluster_type = body.get('type', 'proxmox').strip()
    auth_type = body.get('auth_type', 'token')
    creds = {}
    if auth_type == 'token':
        creds = {
            'token_id':     body.get('token_id', ''),
            'token_secret': body.get('token_secret', ''),
        }
    else:
        creds = {
            'username': body.get('username', ''),
            'password': body.get('password', ''),
        }

    cluster_id = body.get('id') or str(uuid.uuid4())[:8]
    port = int(body.get('port', 8006))
    verify_ssl = bool(body.get('verify_ssl', False))

    db.save_cluster(cluster_id, name, host, port, auth_type, creds, verify_ssl,
                    cluster_type=cluster_type)

    # Enregistrer le client dans le manager
    conf = db.get_cluster(cluster_id)
    client = _make_client(conf)
    ok, msg = client.ping()
    if ok:
        mgr.register(cluster_id, client)

    return jsonify({'id': cluster_id, 'type': cluster_type,
                    'status': 'connected' if ok else 'error', 'msg': msg}), 201


@bp.route('/<cluster_id>', methods=['GET'])
def get_cluster(cluster_id):
    conf = db.get_cluster(cluster_id)
    if not conf:
        return jsonify({'error': 'Cluster introuvable'}), 404
    return jsonify(_enrich(conf))


@bp.route('/<cluster_id>', methods=['PUT'])
def update_cluster(cluster_id):
    conf = db.get_cluster(cluster_id)
    if not conf:
        return jsonify({'error': 'Cluster introuvable'}), 404
    body = request.get_json(silent=True) or {}
    name = body.get('name', conf['name'])
    host = body.get('host', conf['host'])
    port = int(body.get('port', conf['port']))
    auth_type = body.get('auth_type', conf['auth_type'])
    creds = body.get('credentials', conf['credentials'])
    verify_ssl = bool(body.get('verify_ssl', conf['verify_ssl']))
    cluster_type = body.get('type', conf.get('type', 'proxmox'))
    db.save_cluster(cluster_id, name, host, port, auth_type, creds, verify_ssl,
                    cluster_type=cluster_type)
    mgr.unregister(cluster_id)
    return jsonify({'ok': True})


@bp.route('/<cluster_id>', methods=['DELETE'])
def remove_cluster(cluster_id):
    db.delete_cluster(cluster_id)
    mgr.unregister(cluster_id)
    return jsonify({'ok': True})


@bp.route('/<cluster_id>/ping', methods=['POST'])
def ping_cluster(cluster_id):
    conf = db.get_cluster(cluster_id)
    if not conf:
        return jsonify({'error': 'Cluster introuvable'}), 404
    client = _make_client(conf)
    ok, msg = client.ping()
    if ok:
        mgr.register(cluster_id, client)
    return jsonify({'ok': ok, 'msg': msg})
