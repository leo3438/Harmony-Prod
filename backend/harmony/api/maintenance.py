# -*- coding: utf-8 -*-
"""Blueprint maintenance — mode maintenance nœud Proxmox."""
import uuid
import json
import logging
import threading
from datetime import datetime, timezone

from flask import Blueprint, request, jsonify
from harmony import db
from harmony.api.errors import report_errors
from harmony.api.rolling_update import _wait_task
from harmony.proxmox import manager as mgr

bp = Blueprint('maintenance', __name__)
report_errors(bp)
logger = logging.getLogger('harmony.api.maintenance')


def _utcnow():
    return datetime.now(timezone.utc).isoformat()


def _do_migrations(session_id: str, cluster_id: str, node: str, vm_list: list, target_nodes: list):
    """Migre les VM une par une, et attend la fin de chaque migration."""
    migrations = [{
        'vmid': vm['vmid'],
        'vmtype': vm['type'],
        'from_node': node,
        'to_node': target_nodes[i % len(target_nodes)],
        'status': 'pending',
    } for i, vm in enumerate(vm_list)]

    def save():
        db.update_maintenance_session(session_id, vm_migrations=json.dumps(migrations))

    db.update_maintenance_session(session_id, status='migrating', started_at=_utcnow())
    save()
    for vm, mig in zip(vm_list, migrations):
        mig['status'] = 'migrating'
        save()
        try:
            client = mgr.require(cluster_id)
            migrate = client.qemu_migrate if mig['vmtype'] == 'qemu' else client.lxc_migrate
            running = vm.get('status') == 'running'
            _wait_task(client, node, migrate(node, mig['vmid'], mig['to_node'], running))
            mig['status'] = 'migrated'
        except Exception as e:
            logger.warning(f'[maintenance] migration {mig["vmid"]} failed: {e}')
            mig['status'] = 'error'
        save()

    db.update_maintenance_session(session_id, status='active')

    # Ticket Zammad
    try:
        zc = db.get_zammad_client()
        if not db.get_zammad_config().get('auto_maintenance'):  # case décochée dans les réglages
            zc = None
        if zc:
            sess = db.get_maintenance_session(session_id)
            reason = sess.get('reason', '') if sess else ''
            zc.create_ticket(
                title=f"[Maintenance] Nœud {node} — {cluster_id}",
                body=f"Début maintenance : {reason}\nVMs migrées : "
                     f"{sum(m['status'] == 'migrated' for m in migrations)}/{len(migrations)}",
                tags=['harmony', f'node-{node}', 'maintenance']
            )
    except Exception as e:
        logger.warning(f'[maintenance] ticket Zammad non créé : {e}')


@bp.route('/api/clusters/<cluster_id>/nodes/<node>/maintenance', methods=['GET'])
def get_maintenance_status(cluster_id, node):
    sess = db.get_active_maintenance(cluster_id, node)
    if sess:
        sess['vm_migrations'] = json.loads(sess.get('vm_migrations', '[]'))
        sess['target_nodes'] = json.loads(sess.get('target_nodes', '[]'))
    return jsonify(sess)


@bp.route('/api/clusters/<cluster_id>/nodes/<node>/maintenance/start', methods=['POST'])
def start_maintenance(cluster_id, node):
    data = request.get_json(silent=True) or {}
    reason = data.get('reason', '')
    target_nodes = [n for n in data.get('target_nodes', []) if n != node]
    vm_list = [r for r in mgr.require(cluster_id).cluster_resources('vm') if r.get('node') == node]
    if vm_list and not target_nodes:
        return jsonify({'error': 'Choisir au moins un autre nœud pour accueillir les VM'}), 400

    try:
        session_id = str(uuid.uuid4())
        sess = {
            'id': session_id,
            'cluster_id': cluster_id,
            'node': node,
            'status': 'planned',
            'target_nodes': json.dumps(target_nodes),
            'vm_migrations': json.dumps([]),
            'reason': reason,
            'created_at': _utcnow(),
        }
        db.save_maintenance_session(sess)

        t = threading.Thread(
            target=_do_migrations,
            args=(session_id, cluster_id, node, vm_list, target_nodes),
            daemon=True
        )
        t.start()

        return jsonify({'session_id': session_id}), 201
    except Exception as e:
        logger.exception(e)
        return jsonify({'error': str(e)}), 500


@bp.route('/api/clusters/<cluster_id>/nodes/<node>/maintenance/<session_id>/status', methods=['GET'])
def get_maintenance_progress(cluster_id, node, session_id):
    try:
        sess = db.get_maintenance_session(session_id)
        if not sess:
            return jsonify({'error': 'not found'}), 404
        sess['vm_migrations'] = json.loads(sess.get('vm_migrations', '[]'))
        sess['target_nodes'] = json.loads(sess.get('target_nodes', '[]'))
        return jsonify(sess)
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/api/clusters/<cluster_id>/nodes/<node>/maintenance/<session_id>/end', methods=['POST'])
def end_maintenance(cluster_id, node, session_id):
    try:
        data = request.get_json() or {}
        db.update_maintenance_session(session_id, status='done', ended_at=_utcnow())
        return jsonify({'ok': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/api/clusters/<cluster_id>/maintenance/sessions', methods=['GET'])
def list_sessions(cluster_id):
    sessions = db.list_maintenance_sessions(cluster_id)
    for s in sessions:
        s['vm_migrations'] = json.loads(s.get('vm_migrations', '[]'))
        s['target_nodes'] = json.loads(s.get('target_nodes', '[]'))
    return jsonify(sessions)
