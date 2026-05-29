# -*- coding: utf-8 -*-
"""
ArmonyProx — Ceph Manager.

GET /api/clusters/<cluster_id>/ceph/status?node=<node>
GET /api/clusters/<cluster_id>/ceph/pools?node=<node>
GET /api/clusters/<cluster_id>/ceph/osds?node=<node>
GET /api/clusters/<cluster_id>/ceph/mon?node=<node>
"""

import logging
from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.ceph')
ceph_bp = Blueprint('ceph', __name__, url_prefix='/api/clusters')


def _get_client(cluster_id):
    client = mgr.get(cluster_id)
    if not client:
        return None, (jsonify({'error': f'Cluster {cluster_id} non connecté'}), 404)
    return client, None


def _require_node():
    node = request.args.get('node', '').strip()
    if not node:
        return None, (jsonify({'error': 'Le paramètre "node" est requis'}), 400)
    return node, None


@ceph_bp.route('/<cluster_id>/ceph/status', methods=['GET'])
def ceph_status(cluster_id):
    """Retourne le statut global Ceph."""
    client, err = _get_client(cluster_id)
    if err:
        return err
    node, err = _require_node()
    if err:
        return err
    try:
        return jsonify(client.ceph_status(node))
    except Exception as e:
        logger.warning(f'[ceph] status {cluster_id}: {e}')
        return jsonify({'error': str(e)}), 500


@ceph_bp.route('/<cluster_id>/ceph/pools', methods=['GET'])
def ceph_pools(cluster_id):
    """Retourne la liste des pools Ceph."""
    client, err = _get_client(cluster_id)
    if err:
        return err
    node, err = _require_node()
    if err:
        return err
    try:
        return jsonify(client.ceph_pools(node))
    except Exception as e:
        logger.warning(f'[ceph] pools {cluster_id}: {e}')
        return jsonify({'error': str(e)}), 500


@ceph_bp.route('/<cluster_id>/ceph/osds', methods=['GET'])
def ceph_osds(cluster_id):
    """Retourne la liste des OSDs Ceph."""
    client, err = _get_client(cluster_id)
    if err:
        return err
    node, err = _require_node()
    if err:
        return err
    try:
        return jsonify(client.ceph_osds(node))
    except Exception as e:
        logger.warning(f'[ceph] osds {cluster_id}: {e}')
        return jsonify({'error': str(e)}), 500


@ceph_bp.route('/<cluster_id>/ceph/mon', methods=['GET'])
def ceph_mon(cluster_id):
    """Retourne les moniteurs Ceph."""
    client, err = _get_client(cluster_id)
    if err:
        return err
    node, err = _require_node()
    if err:
        return err
    try:
        return jsonify(client.ceph_mon(node))
    except Exception as e:
        logger.warning(f'[ceph] mon {cluster_id}: {e}')
        return jsonify({'error': str(e)}), 500
