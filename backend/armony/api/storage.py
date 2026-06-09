# -*- coding: utf-8 -*-
"""
ArmonyProx — API stockage.

GET /api/clusters/<id>/storages
    Agrège tous les storages de tous les noeuds du cluster.
    Les storages partagés (shared=1) n'apparaissent qu'une seule fois.

GET /api/clusters/<id>/storages/<storage>/content
    ?node=<node>  (obligatoire)
    ?content=<type>  (optionnel: iso | backup | images | vztmpl | rootdir)
    ?vmid=<id>    (optionnel)
    Liste le contenu d'un storage.
"""

import logging
from flask import Blueprint, jsonify, request
from armony.proxmox import manager as mgr

logger = logging.getLogger('armony.api.storage')
bp = Blueprint('storage', __name__, url_prefix='/api/clusters')


def _client(cluster_id):
    c = mgr.get(cluster_id)
    if not c:
        return None, (jsonify({'error': f'Cluster {cluster_id} non connecté'}), 404)
    return c, None


# ── Liste agrégée des storages ────────────────────────────────────────────────

@bp.route('/<cluster_id>/storages', methods=['GET'])
def list_storages(cluster_id):
    client, err = _client(cluster_id)
    if err:
        return err

    try:
        all_nodes = client.nodes() or []
        pve_nodes = [n['node'] for n in all_nodes]
        # Bug #4 : ne boucler que sur les nœuds online (offline → timeout 15s)
        online_nodes = [n['node'] for n in all_nodes if n.get('status') == 'online']
    except Exception as e:
        return jsonify({'error': str(e)}), 500

    seen_shared: set[str] = set()
    result = []

    for node in online_nodes:
        try:
            pools = client.node_storage(node)
        except Exception as e:
            logger.warning(f'node_storage {node}: {e}')
            continue

        for pool in pools:
            sid   = pool.get('storage', '')
            shared = bool(pool.get('shared', 0))

            # Ne pas dupliquer les storages partagés
            if shared:
                if sid in seen_shared:
                    continue
                seen_shared.add(sid)

            pool['_node']   = node
            pool['_shared'] = shared
            result.append(pool)

    # Trier: actifs en premier, puis par nom
    result.sort(key=lambda s: (0 if s.get('active') else 1, s.get('storage', '')))
    return jsonify({'storages': result, 'nodes': pve_nodes})


# ── Contenu d'un storage ──────────────────────────────────────────────────────

@bp.route('/<cluster_id>/storages/<storage>/content', methods=['GET'])
def storage_content(cluster_id, storage):
    client, err = _client(cluster_id)
    if err:
        return err

    node    = request.args.get('node', '').strip()
    content = request.args.get('content', '').strip() or None
    vmid    = request.args.get('vmid', type=int)

    if not node:
        return jsonify({'error': '"node" requis'}), 400

    try:
        items = client.storage_content(node, storage, content, vmid)
        # Trier du plus récent au plus ancien (ctime si dispo, sinon volid)
        items.sort(key=lambda x: x.get('ctime', 0), reverse=True)
        return jsonify({'content': items})
    except Exception as e:
        logger.warning(f'storage_content {storage}@{node}: {e}')
        return jsonify({'error': str(e)}), 500
