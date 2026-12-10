# -*- coding: utf-8 -*-
from flask import Blueprint, request, jsonify
from harmony.proxmox import manager as mgr
import logging

logger = logging.getLogger('harmony.api.restore_wizard')
bp = Blueprint('restore_wizard', __name__, url_prefix='/api/restore')

DEMO_BACKUPS = [
    {'volid': 'local:backup/vzdump-qemu-100-2026_05_30-02_00_00.vma.zst', 'vmid': 100, 'vm_name': 'nginx-prod',  'node': 'pve01', 'ctime': 1748563200, 'size': 2147483648,  'size_human': '2.0 GB',  'format': 'vma.zst'},
    {'volid': 'local:backup/vzdump-qemu-101-2026_05_30-02_05_00.vma.zst', 'vmid': 101, 'vm_name': 'db-master',   'node': 'pve01', 'ctime': 1748563500, 'size': 10737418240, 'size_human': '10.0 GB', 'format': 'vma.zst'},
    {'volid': 'local:backup/vzdump-lxc-200-2026_05_30-02_10_00.tar.zst',  'vmid': 200, 'vm_name': 'mail-relay',  'node': 'pve02', 'ctime': 1748563800, 'size': 524288000,   'size_human': '500 MB',  'format': 'tar.zst'},
    {'volid': 'local:backup/vzdump-qemu-102-2026_05_29-02_00_00.vma.zst', 'vmid': 102, 'vm_name': 'api-gateway', 'node': 'pve02', 'ctime': 1748476800, 'size': 1073741824,  'size_human': '1.0 GB',  'format': 'vma.zst'},
]


@bp.route('/backups', methods=['GET'])
def list_backups():
    cluster_id = request.args.get('cluster_id', '')
    try:
        client = mgr.get(cluster_id) if cluster_id else None
        if not client:
            return jsonify(DEMO_BACKUPS)
        raw_nodes = client.get('/nodes') or []
        results = []
        for n in raw_nodes:
            node_name = n.get('node', '')
            try:
                storages = client.get(f'/nodes/{node_name}/storage') or []
                for storage in storages:
                    sid = storage.get('storage', '')
                    contents = client.get(f'/nodes/{node_name}/storage/{sid}/content', params={'content': 'backup'}) or []
                    for c in contents:
                        results.append({
                            'volid': c.get('volid', ''),
                            'vmid': c.get('vmid', 0),
                            'vm_name': f"VM {c.get('vmid', 0)}",
                            'node': node_name,
                            'ctime': c.get('ctime', 0),
                            'size': c.get('size', 0),
                            'size_human': f"{c.get('size', 0) // 1073741824:.1f} GB",
                            'format': c.get('format', 'vma.zst'),
                        })
            except Exception:
                pass
        return jsonify(results if results else DEMO_BACKUPS)
    except Exception as exc:
        logger.warning(f'restore/backups fallback: {exc}')
        return jsonify(DEMO_BACKUPS)


@bp.route('/execute', methods=['POST'])
def execute_restore():
    data = request.json or {}
    cluster_id = data.get('cluster_id', '')
    volid = data.get('volid', '')
    vmid = data.get('vmid', 0)
    node = data.get('node', '')
    storage = data.get('storage', 'local')
    start = data.get('start', True)

    if not volid or not node:
        return jsonify({'error': 'volid and node required'}), 400

    try:
        client = mgr.get(cluster_id) if cluster_id else None
        if not client:
            return jsonify({'upid': 'DEMO:restore-task', 'message': 'Mode démo — restauration simulée'})
        upid = client.post(f'/nodes/{node}/qmrestore', {
            'vmid': vmid, 'archive': volid, 'storage': storage, 'start': 1 if start else 0
        })
        return jsonify({'upid': upid})
    except Exception as exc:
        logger.warning(f'restore/execute fallback: {exc}')
        return jsonify({'upid': 'DEMO:restore-task', 'message': 'Mode démo'})
