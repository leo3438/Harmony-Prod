# -*- coding: utf-8 -*-
"""
ArmonyProx — API gestion SDN (Software Defined Networking) Proxmox.

GET    /api/clusters/<cid>/sdn/zones    → liste des zones SDN
GET    /api/clusters/<cid>/sdn/vnets    → liste des VNets SDN
POST   /api/clusters/<cid>/sdn/vnets    → créer un VNet
DELETE /api/clusters/<cid>/sdn/vnets/<vnet_id> → supprimer un VNet
GET    /api/clusters/<cid>/sdn/status   → statut global SDN
"""

import logging
from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.sdn_manager')
bp = Blueprint('sdn_manager', __name__, url_prefix='/api/clusters')


def _client(cid):
    c = mgr.get(cid)
    if not c:
        return None, (jsonify({'error': 'Cluster introuvable'}), 404)
    return c, None


@bp.route('/<cid>/sdn/zones', methods=['GET'])
def sdn_zones(cid):
    client, err = _client(cid)
    if err:
        return err
    try:
        zones = client._get('/cluster/sdn/zones') or []
        return jsonify({'zones': zones})
    except Exception as e:
        logger.warning(f'sdn_zones {cid}: {e}')
        return jsonify({'zones': []})


@bp.route('/<cid>/sdn/vnets', methods=['GET'])
def sdn_vnets(cid):
    client, err = _client(cid)
    if err:
        return err
    try:
        vnets = client._get('/cluster/sdn/vnets') or []
        return jsonify({'vnets': vnets})
    except Exception as e:
        logger.warning(f'sdn_vnets {cid}: {e}')
        return jsonify({'vnets': []})


@bp.route('/<cid>/sdn/vnets', methods=['POST'])
def sdn_vnet_create(cid):
    client, err = _client(cid)
    if err:
        return err

    body = request.get_json(silent=True) or {}
    vnet = body.get('vnet', '').strip()
    zone = body.get('zone', '').strip()

    if not vnet:
        return jsonify({'error': '"vnet" requis'}), 400
    if not zone:
        return jsonify({'error': '"zone" requis'}), 400

    data = {'vnet': vnet, 'zone': zone}
    tag = body.get('tag')
    if tag is not None:
        data['tag'] = int(tag)

    try:
        client._post('/cluster/sdn/vnets', data)
        logger.info(f'VNet SDN créé: {vnet} dans zone {zone} ({cid})')
        return jsonify({'ok': True})
    except Exception as e:
        logger.warning(f'sdn_vnet_create {cid}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cid>/sdn/vnets/<vnet_id>', methods=['DELETE'])
def sdn_vnet_delete(cid, vnet_id):
    client, err = _client(cid)
    if err:
        return err
    try:
        client._delete(f'/cluster/sdn/vnets/{vnet_id}')
        logger.info(f'VNet SDN supprimé: {vnet_id} ({cid})')
        return jsonify({'ok': True})
    except Exception as e:
        logger.warning(f'sdn_vnet_delete {cid}/{vnet_id}: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/<cid>/sdn/status', methods=['GET'])
def sdn_status(cid):
    client, err = _client(cid)
    if err:
        return err
    try:
        status = client._get('/cluster/sdn') or {}
        return jsonify({'status': status})
    except Exception as e:
        logger.warning(f'sdn_status {cid}: {e}')
        return jsonify({'status': {}})
