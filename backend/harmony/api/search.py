# -*- coding: utf-8 -*-
"""
Harmony — API Recherche globale.

GET /api/search?q=xxx&cluster=optional
Cherche dans toutes les VMs de tous les clusters.
"""

import logging
from flask import Blueprint, jsonify, request
from harmony.proxmox import manager as mgr
from harmony.api.errors import message, report_errors
from harmony import db

logger = logging.getLogger('harmony.api.search')
bp = Blueprint('search', __name__, url_prefix='/api')
report_errors(bp)

@bp.route('/search', methods=['GET'])
def search():
    q = (request.args.get('q') or '').strip().lower()
    cluster_filter = request.args.get('cluster', '').strip()
    if not q:
        return jsonify({'results': []})

    results, errors = [], []
    for cluster in db.load_all_clusters():
        cid = cluster['id']
        if cluster_filter and cid != cluster_filter:
            continue
        try:
            resources = mgr.require(cid).cluster_resources()
        except Exception as e:
            logger.warning(f'[search] cluster {cid} : {e}')
            errors.append(f"{cluster['name']} : {message(e)}")
            continue
        for r in resources:
            kind = r.get('type')
            if kind in ('qemu', 'lxc'):
                vmid = str(r.get('vmid', ''))
                name = r.get('name') or f'VM {vmid}'
                if q in name.lower() or q in vmid:
                    results.append({'type': 'vm', 'id': vmid, 'name': name, 'cluster_id': cid,
                                    'node': r.get('node', ''), 'status': r.get('status', 'unknown'),
                                    'vmtype': kind})
            elif kind == 'node' and q in r.get('node', '').lower():
                results.append({'type': 'node', 'id': r['node'], 'name': r['node'], 'cluster_id': cid,
                                'node': r['node'], 'status': r.get('status', 'unknown'), 'vmtype': None})
    return jsonify({'results': results[:50], 'errors': errors})
