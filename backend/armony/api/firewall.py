# -*- coding: utf-8 -*-
"""
ArmonyProx — API Firewall Proxmox.

GET    /api/clusters/<id>/vms/<type>/<vmid>/firewall/rules?node=
POST   /api/clusters/<id>/vms/<type>/<vmid>/firewall/rules?node=
PUT    /api/clusters/<id>/vms/<type>/<vmid>/firewall/rules/<pos>?node=
DELETE /api/clusters/<id>/vms/<type>/<vmid>/firewall/rules/<pos>?node=
GET    /api/clusters/<id>/vms/<type>/<vmid>/firewall/options?node=
PUT    /api/clusters/<id>/vms/<type>/<vmid>/firewall/options?node=
GET    /api/clusters/<id>/firewall/rules        (cluster-level)
GET    /api/clusters/<id>/nodes/<node>/firewall/rules
"""

import logging
from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.firewall')
bp = Blueprint('firewall', __name__, url_prefix='/api/clusters')


def _client(cluster_id):
    c = mgr.get(cluster_id)
    if not c:
        return None, (jsonify({'error': f'Cluster {cluster_id} non connecté'}), 404)
    return c, None


# ── Règles par VM ─────────────────────────────────────────────────────────────

@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/firewall/rules', methods=['GET'])
def list_vm_rules(cluster_id, vm_type, vmid):
    client, err = _client(cluster_id)
    if err:
        return err
    node = request.args.get('node', '').strip()
    if not node:
        return jsonify({'error': '"node" requis'}), 400
    try:
        rules = client.firewall_rules(node, vm_type, vmid)
        return jsonify({'rules': rules})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/firewall/rules', methods=['POST'])
def create_vm_rule(cluster_id, vm_type, vmid):
    client, err = _client(cluster_id)
    if err:
        return err
    body = request.get_json(force=True) or {}
    node = body.pop('node', '').strip()
    if not node:
        return jsonify({'error': '"node" requis'}), 400
    try:
        client.firewall_rule_create(node, vm_type, vmid, body)
        return jsonify({'ok': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/firewall/rules/<int:pos>', methods=['PUT'])
def update_vm_rule(cluster_id, vm_type, vmid, pos):
    client, err = _client(cluster_id)
    if err:
        return err
    body = request.get_json(force=True) or {}
    node = body.pop('node', '').strip()
    if not node:
        return jsonify({'error': '"node" requis'}), 400
    try:
        client.firewall_rule_update(node, vm_type, vmid, pos, body)
        return jsonify({'ok': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/firewall/rules/<int:pos>', methods=['DELETE'])
def delete_vm_rule(cluster_id, vm_type, vmid, pos):
    client, err = _client(cluster_id)
    if err:
        return err
    node = request.args.get('node', '').strip()
    if not node:
        return jsonify({'error': '"node" requis'}), 400
    try:
        client.firewall_rule_delete(node, vm_type, vmid, pos)
        return jsonify({'ok': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/firewall/options', methods=['GET'])
def get_fw_options(cluster_id, vm_type, vmid):
    client, err = _client(cluster_id)
    if err:
        return err
    node = request.args.get('node', '').strip()
    if not node:
        return jsonify({'error': '"node" requis'}), 400
    try:
        opts = client.firewall_options(node, vm_type, vmid)
        return jsonify({'options': opts})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/vms/<vm_type>/<int:vmid>/firewall/options', methods=['PUT'])
def update_fw_options(cluster_id, vm_type, vmid):
    client, err = _client(cluster_id)
    if err:
        return err
    body = request.get_json(force=True) or {}
    node = body.pop('node', '').strip()
    if not node:
        return jsonify({'error': '"node" requis'}), 400
    try:
        client.firewall_options_update(node, vm_type, vmid, **body)
        return jsonify({'ok': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


# ── Règles cluster & nœud ─────────────────────────────────────────────────────

@bp.route('/<cluster_id>/firewall/rules', methods=['GET'])
def cluster_rules(cluster_id):
    client, err = _client(cluster_id)
    if err:
        return err
    try:
        rules = client.cluster_firewall_rules()
        return jsonify({'rules': rules})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/nodes/<node>/firewall/rules', methods=['GET'])
def node_rules(cluster_id, node):
    client, err = _client(cluster_id)
    if err:
        return err
    try:
        rules = client.node_firewall_rules(node)
        return jsonify({'rules': rules})
    except Exception as e:
        return jsonify({'error': str(e)}), 500
