# -*- coding: utf-8 -*-
"""
Harmony — API gestion des clusters Proxmox.

GET  /api/clusters               liste des clusters enregistrés + statut
POST /api/clusters               ajouter un cluster
GET  /api/clusters/<id>          détail + noeuds
GET  /api/clusters/<id>/settings réglages, sans les secrets
PUT  /api/clusters/<id>          mettre à jour
DELETE /api/clusters/<id>        supprimer
POST /api/clusters/<id>/ping     tester la connexion
"""

import re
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
            port=conf.get('port') or 22,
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
            port=conf.get('port') or 5986,
            verify_ssl=conf.get('verify_ssl', False),
        )
    elif cluster_type == 'docker':
        from harmony.plugins.docker_plugin import DockerClient
        return DockerClient(
            conf['host'], conf.get('port', 2376),
            tls=creds.get('tls', False),
            client_cert=creds.get('client_cert', ''),
            client_key=creds.get('client_key', ''),
        )
    elif cluster_type == 'aws':
        from harmony.plugins.aws_plugin import AWSClient
        return AWSClient(
            creds.get('username', conf.get('username', '')),   # access_key_id
            creds.get('password', conf.get('password', '')),   # secret_access_key
            creds.get('region') or 'eu-west-1',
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


DEFAULT_PORTS = {'proxmox': 8006, 'vmware': 443, 'libvirt': 22, 'xcpng': 443,
                 'hyperv': 5986, 'docker': 2376, 'aws': 443}
SECRETS = ('password', 'token_secret', 'ssh_key', 'client_key')
TOKEN_ID = re.compile(r'[^@!\s]+@[^@!\s]+![^@!\s]+')


def _text(body: dict, key: str) -> str:
    value = body.get(key)
    return value.strip() if isinstance(value, str) else ''


def _read_credentials(cluster_type: str, body: dict) -> dict:
    """Identifiants du formulaire. ValueError s'il en manque."""
    username, password = _text(body, 'username'), body.get('password') or ''
    if not isinstance(password, str):
        raise ValueError('Mot de passe invalide')
    login = {'username': username, 'password': password}

    if cluster_type == 'proxmox':
        if password and '@' not in username:
            login['username'] = f'{username or "root"}@pam'
        token_id, secret = _text(body, 'token_id'), _text(body, 'token_secret')
        if token_id or secret:
            if not TOKEN_ID.fullmatch(token_id) or not secret:
                raise ValueError("Jeton d'API incomplet : identifiant (utilisateur@pam!nom) et secret requis")
            # Le mot de passe, facultatif, sert alors aux pages qui passent par SSH
            return {'token_id': token_id, 'token_secret': secret, **(login if password else {})}
        if not password:
            raise ValueError("Jeton d'API ou mot de passe requis")
        return login
    if cluster_type == 'docker':
        cert, key = _text(body, 'client_cert'), _text(body, 'client_key')
        if not body.get('tls'):
            return {'tls': False}
        if bool(cert) != bool(key):
            raise ValueError('Certificat client et clé vont ensemble')
        return {'tls': True, **({'client_cert': cert, 'client_key': key} if cert else {})}
    if cluster_type == 'libvirt':
        key = _text(body, 'ssh_key')
        if not password and not key:
            raise ValueError('Mot de passe ou clé SSH requis')
        return {**login, 'username': username or 'root', **({'ssh_key': key} if key else {})}
    if not username or not password:
        raise ValueError('Identifiants requis')
    if cluster_type == 'aws':
        return {**login, 'region': _text(body, 'region') or 'eu-west-1'}
    return login


def _try(client, cluster_type: str) -> str:
    """Ce qui empêche d'utiliser ce cluster, ou '' si tout va bien."""
    try:
        ok, msg = client.ping()
        if ok and cluster_type == 'proxmox' \
                and not any(r.get('type') == 'node' for r in client.cluster_resources()):
            return ("Connexion réussie, mais ce compte ne voit aucun nœud : lui donner un rôle "
                    "(PVEAdmin, ou PVEAuditor pour consulter) sur « / » dans Proxmox")
    except Exception as e:
        ok, msg = False, str(e)
    if ok:
        return ''
    if 'CERTIFICATE_VERIFY_FAILED' in msg:
        return ('Le certificat du serveur n\'est garanti par aucune autorité : '
                'décocher la vérification du certificat')
    return f'Connexion impossible : {msg}'


def _read_form(cluster_type: str, body: dict) -> dict:
    """Réglages du formulaire. ValueError s'ils sont incomplets."""
    name, host = _text(body, 'name'), _text(body, 'host')
    if cluster_type != 'docker':  # une adresse copiée depuis le navigateur
        host = re.sub(r'^https?://|/.*$', '', host)
    creds = _read_credentials(cluster_type, body)
    try:
        port = int(body.get('port') or DEFAULT_PORTS[cluster_type])
    except (TypeError, ValueError):
        port = 0
    if cluster_type == 'aws':
        host = creds['region']
    elif cluster_type in ('proxmox', 'vmware') and (pasted := re.fullmatch(r'([^:]+):(\d+)', host)):
        host, port = pasted[1], int(pasted[2])
    if not 1 <= port <= 65535:
        raise ValueError('Port invalide')
    if not name or not host:
        raise ValueError('Nom et hôte requis')
    return {'name': name, 'host': host, 'port': port, 'type': cluster_type,
            'credentials': creds, 'verify_ssl': bool(body.get('verify_ssl', False))}


def _connect_and_save(conf: dict):
    """N'enregistre le cluster que si l'on arrive à s'y connecter. ValueError sinon."""
    client = _make_client(conf)
    if problem := _try(client, conf['type']):
        raise ValueError(problem)
    _save(conf)
    mgr.register(conf['id'], client)


def _save(conf: dict):
    creds = conf['credentials']
    db.save_cluster(conf['id'], conf['name'], conf['host'], conf['port'],
                    'token' if 'token_id' in creds else 'password',
                    creds, conf['verify_ssl'], cluster_type=conf['type'])


@bp.route('', methods=['POST'])
def add_cluster():
    body = request.get_json(silent=True) or {}
    cluster_type = body.get('type') or 'proxmox'
    if cluster_type not in DEFAULT_PORTS:
        return jsonify({'error': "Type d'hyperviseur inconnu"}), 400
    try:
        conf = {'id': str(uuid.uuid4())[:8], **_read_form(cluster_type, body)}
        _connect_and_save(conf)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'id': conf['id'], 'name': conf['name'], 'host': conf['host'], 'type': cluster_type,
                    'status': 'connected'}), 201


@bp.route('/<cluster_id>', methods=['GET'])
def get_cluster(cluster_id):
    conf = db.get_cluster(cluster_id)
    if not conf:
        return jsonify({'error': 'Cluster introuvable'}), 404
    return jsonify(_enrich(conf))


@bp.route('/<cluster_id>/settings', methods=['GET'])
def get_settings(cluster_id):
    conf = db.get_cluster(cluster_id)
    if not conf:
        return jsonify({'error': 'Cluster introuvable'}), 404
    creds = conf['credentials']
    return jsonify({
        **{k: conf[k] for k in ('id', 'name', 'type', 'host', 'port', 'verify_ssl')},
        **{k: creds.get(k) for k in ('username', 'token_id', 'region', 'client_cert', 'tls')},
        'saved_secrets': [k for k in SECRETS if creds.get(k)],
    })


@bp.route('/<cluster_id>', methods=['PUT'])
def update_cluster(cluster_id):
    """Un secret laissé vide est conservé, sauf si le serveur change."""
    old = db.get_cluster(cluster_id)
    if not old:
        return jsonify({'error': 'Cluster introuvable'}), 404
    body = request.get_json(silent=True) or {}
    creds = old['credentials']
    kept = {k: creds[k] for k in SECRETS if creds.get(k) and not body.get(k)}
    # Un secret sans ce qui l'accompagne n'est plus utilisé
    if not body.get('token_id'):
        kept.pop('token_secret', None)
    elif not body.get('username'):
        kept.pop('password', None)
    if not body.get('client_cert'):
        kept.pop('client_key', None)
    try:
        conf = {'id': cluster_id, **_read_form(old['type'], {**body, **kept})}
        same_server = all(conf[k] == old[k] for k in ('host', 'port', 'verify_ssl'))
        if kept and old['type'] != 'aws' and not same_server:
            raise ValueError("L'adresse ou la vérification du certificat change : saisir à nouveau les mots de passe "
                             "et clés, pour ne pas envoyer les anciens à un autre serveur")
        if same_server and conf['credentials'] == creds:
            _save(conf)  # seul le nom change : possible même si le serveur est éteint
        else:
            _connect_and_save(conf)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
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
