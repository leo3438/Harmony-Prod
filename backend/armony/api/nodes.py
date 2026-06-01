# -*- coding: utf-8 -*-
"""
ArmonyProx — API noeuds et ressources.

GET /api/clusters/<id>/nodes
GET /api/clusters/<id>/nodes/<node>
GET /api/clusters/<id>/vms
GET /api/clusters/<id>/topology
"""

import logging
from flask import Blueprint, jsonify
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.nodes')
bp = Blueprint('nodes', __name__, url_prefix='/api/clusters')


def _get_client(cluster_id):
    client = mgr.get(cluster_id)
    if not client:
        return None, jsonify({'error': f'Cluster {cluster_id} non connecté'}), 404
    return client, None, None


@bp.route('/<cluster_id>/nodes', methods=['GET'])
def list_nodes(cluster_id):
    client, err, code = _get_client(cluster_id)
    if err:
        return err, code
    try:
        nodes = client.nodes()
        return jsonify({'data': nodes})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/nodes/<node>', methods=['GET'])
def node_detail(cluster_id, node):
    client, err, code = _get_client(cluster_id)
    if err:
        return err, code
    client_type = client.get_type() if hasattr(client, 'get_type') else 'proxmox'
    if client_type != 'proxmox':
        # Plugins non-Proxmox : retourner les infos de base depuis nodes()
        try:
            all_nodes = client.nodes()
            node_info = next((n for n in all_nodes if n.get('id') == node or n.get('name') == node), {})
            return jsonify({'status': node_info, 'network': [], 'storage': []})
        except Exception as e:
            return jsonify({'error': str(e)}), 500
    try:
        status = client.node_status(node)
    except Exception as e:
        logger.warning(f'[nodes] node_status {node}: {e}')
        # Nœud probablement offline — retourner un status minimal
        status = {'node': node, 'status': 'offline', 'uptime': 0}
    try:
        network = client.node_network(node)
    except Exception:
        network = []
    try:
        storage = client.node_storage(node)
    except Exception:
        storage = []
    return jsonify({'status': status, 'network': network, 'storage': storage})


@bp.route('/<cluster_id>/vms', methods=['GET'])
def list_vms(cluster_id):
    client, err, code = _get_client(cluster_id)
    if err:
        return err, code
    try:
        client_type = client.get_type() if hasattr(client, 'get_type') else 'proxmox'
        if client_type == 'proxmox':
            # Proxmox : utiliser cluster_resources() pour les métadonnées complètes
            resources = client.cluster_resources()
            vms = [
                {
                    'vmid':      r.get('vmid'),
                    'name':      r.get('name') or f"{r.get('type')}{r.get('vmid')}",
                    'type':      r.get('type'),
                    'status':    r.get('status'),
                    'node':      r.get('node'),
                    'cluster_id': cluster_id,
                    'cpu':       r.get('cpu', 0),
                    'maxcpu':    r.get('maxcpu', 1),
                    'mem':       r.get('mem', 0),
                    'maxmem':    r.get('maxmem', 1),
                    'disk':      r.get('disk', 0),
                    'maxdisk':   r.get('maxdisk', 1),
                    'uptime':    r.get('uptime', 0),
                    'tags':      r.get('tags', ''),
                    'template':  bool(r.get('template')),
                }
                for r in resources
                if r.get('type') in ('qemu', 'lxc')
            ]
        else:
            # Plugins génériques : utiliser l'interface commune
            raw_vms = client.vms()
            vms = [
                {
                    'vmid':      v.get('vmid'),
                    'name':      v.get('name') or str(v.get('vmid', '')),
                    'type':      v.get('type', client_type),
                    'status':    v.get('status'),
                    'node':      v.get('node', ''),
                    'cluster_id': cluster_id,
                    'cpu':       v.get('cpu', 0),
                    'maxcpu':    v.get('maxcpu', 1),
                    'mem':       v.get('mem', 0),
                    'maxmem':    v.get('maxmem', 1),
                    'disk':      v.get('disk', 0),
                    'maxdisk':   v.get('maxdisk', 0),
                    'uptime':    v.get('uptime', 0),
                    'tags':      v.get('tags', ''),
                    'template':  bool(v.get('template', False)),
                }
                for v in raw_vms
            ]
        return jsonify({'vms': vms})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/<cluster_id>/topology', methods=['GET'])
def topology(cluster_id):
    client, err, code = _get_client(cluster_id)
    if err:
        return err, code
    try:
        nodes_out = []
        links_out = []

        nodes_out.append({'id': f'cluster:{cluster_id}', 'kind': 'cluster', 'label': cluster_id})

        pve_nodes = [n['node'] for n in (client.nodes() or [])]

        for node in pve_nodes:
            node_id = f'node:{node}'
            nodes_out.append({'id': node_id, 'kind': 'node', 'label': node, 'parent_id': f'cluster:{cluster_id}'})
            links_out.append({'source': f'cluster:{cluster_id}', 'target': node_id, 'kind': 'tree'})

            for nic in client.node_network(node):
                t = nic.get('type', '')
                iface = nic.get('iface', '')
                if not iface or t not in ('bridge', 'bond', 'OVSBridge', 'OVSBond'):
                    continue
                br_id = f'br:{node}:{iface}'
                kind = 'bridge' if 'bridge' in t.lower() else 'bond'
                nodes_out.append({'id': br_id, 'kind': kind, 'label': iface, 'parent_id': node_id,
                                  'meta': {'address': nic.get('address') or nic.get('cidr', ''), 'type': t}})
                links_out.append({'source': node_id, 'target': br_id, 'kind': 'has-iface'})

        for sdn in client.sdn_vnets():
            vnet = sdn.get('vnet') or sdn.get('name', '')
            if not vnet:
                continue
            vid = f'sdn:{vnet}'
            nodes_out.append({'id': vid, 'kind': 'sdn_vnet', 'label': vnet,
                               'parent_id': f'cluster:{cluster_id}', 'meta': {'zone': sdn.get('zone', '')}})
            links_out.append({'source': f'cluster:{cluster_id}', 'target': vid, 'kind': 'sdn'})

        resources = client.cluster_resources()
        vm_count = ct_count = 0
        for r in resources:
            if r.get('type') not in ('qemu', 'lxc'):
                continue
            vmid = r.get('vmid')
            node = r.get('node')
            if not vmid or not node:
                continue
            kind = 'vm' if r.get('type') == 'qemu' else 'ct'
            vm_id = f'{kind}:{vmid}'
            nodes_out.append({'id': vm_id, 'kind': kind, 'label': r.get('name') or str(vmid),
                               'parent_id': f'node:{node}',
                               'meta': {'vmid': vmid, 'status': r.get('status'), 'tags': r.get('tags', '')}})
            try:
                if r['type'] == 'qemu':
                    cfg = client.qemu_config(node, vmid)
                else:
                    cfg = client.lxc_config(node, vmid)
                for k, v in cfg.items():
                    if not k.startswith('net'):
                        continue
                    for part in str(v).split(','):
                        if part.strip().startswith('bridge='):
                            br_name = part.split('=', 1)[1]
                            br_target = f'br:{node}:{br_name}'
                            if any(n['id'] == br_target for n in nodes_out):
                                links_out.append({'source': vm_id, 'target': br_target, 'kind': 'attached'})
            except Exception:
                pass
            if kind == 'vm':
                vm_count += 1
            else:
                ct_count += 1

        return jsonify({
            'cluster': {'id': cluster_id, 'name': cluster_id},
            'nodes': nodes_out,
            'links': links_out,
            'counts': {'nodes': len(pve_nodes), 'vms': vm_count, 'cts': ct_count},
        })
    except Exception as e:
        logger.exception(f'topology {cluster_id}')
        return jsonify({'error': str(e)}), 500
