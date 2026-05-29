# -*- coding: utf-8 -*-
"""Blueprint maintenance — mode maintenance nœud Proxmox."""
import uuid
import json
import logging
import threading
import time
from datetime import datetime, timezone

from flask import Blueprint, request, jsonify
from armony import db
from armony.proxmox import manager as mgr

bp = Blueprint('maintenance', __name__)
logger = logging.getLogger('armony.api.maintenance')


def _utcnow():
    return datetime.now(timezone.utc).isoformat()


def _simulate_migrations(session_id: str, vm_list: list, target_nodes: list):
    """Simulation de migrations (fallback demo)."""
    migrations = []
    for i, vm in enumerate(vm_list):
        target = target_nodes[i % len(target_nodes)] if target_nodes else 'pve02'
        migrations.append({
            'vmid': vm.get('vmid', i + 100),
            'vmtype': vm.get('type', 'qemu'),
            'from_node': vm.get('node', 'pve01'),
            'to_node': target,
            'status': 'pending',
        })
    db.update_maintenance_session(session_id, vm_migrations=json.dumps(migrations), status='migrating')
    for idx in range(len(migrations)):
        time.sleep(2)
        migrations[idx]['status'] = 'migrated'
        db.update_maintenance_session(session_id, vm_migrations=json.dumps(migrations))
    db.update_maintenance_session(session_id, status='active')


def _do_migrations(session_id: str, cluster_id: str, node: str, vm_list: list, target_nodes: list):
    """Lance les migrations réelles ou simule."""
    client = mgr.get(cluster_id)
    migrations = []
    for i, vm in enumerate(vm_list):
        target = target_nodes[i % len(target_nodes)] if target_nodes else node
        migrations.append({
            'vmid': vm.get('vmid', i + 100),
            'vmtype': vm.get('type', 'qemu'),
            'from_node': vm.get('node', node),
            'to_node': target,
            'status': 'pending',
        })
    db.update_maintenance_session(session_id, vm_migrations=json.dumps(migrations), status='migrating', started_at=_utcnow())

    for idx, mig in enumerate(migrations):
        try:
            if client:
                vmtype = mig['vmtype']
                vmid = mig['vmid']
                migrations[idx]['status'] = 'migrating'
                db.update_maintenance_session(session_id, vm_migrations=json.dumps(migrations))
                if vmtype == 'qemu':
                    client._post(f'/nodes/{mig["from_node"]}/qemu/{vmid}/migrate',
                        data={'target': mig['to_node'], 'online': 1})
                else:
                    client._post(f'/nodes/{mig["from_node"]}/lxc/{vmid}/migrate',
                        data={'target': mig['to_node'], 'restart': 1})
                time.sleep(5)
                migrations[idx]['status'] = 'migrated'
            else:
                time.sleep(2)
                migrations[idx]['status'] = 'migrated'
        except Exception as e:
            logger.warning(f'[maintenance] migration {mig["vmid"]} failed: {e}')
            migrations[idx]['status'] = 'error'
        db.update_maintenance_session(session_id, vm_migrations=json.dumps(migrations))

    db.update_maintenance_session(session_id, status='active')

    # Ticket Zammad
    try:
        zc = db.get_zammad_client()
        if zc:
            sess = db.get_maintenance_session(session_id)
            reason = sess.get('reason', '') if sess else ''
            zc.create_ticket(
                title=f"[Maintenance] Nœud {node} — {cluster_id}",
                body=f"Début maintenance : {reason}\nVMs migrées : {len(vm_list)}",
                tags=['armonyprox', f'node-{node}', 'maintenance']
            )
    except Exception:
        pass


@bp.route('/api/clusters/<cluster_id>/nodes/<node>/maintenance', methods=['GET'])
def get_maintenance_status(cluster_id, node):
    try:
        sess = db.get_active_maintenance(cluster_id, node)
        if sess:
            sess['vm_migrations'] = json.loads(sess.get('vm_migrations', '[]'))
            sess['target_nodes'] = json.loads(sess.get('target_nodes', '[]'))
        return jsonify(sess)
    except Exception as e:
        return jsonify(None), 200


@bp.route('/api/clusters/<cluster_id>/nodes/<node>/maintenance/start', methods=['POST'])
def start_maintenance(cluster_id, node):
    try:
        data = request.get_json() or {}
        reason = data.get('reason', '')
        target_nodes = data.get('target_nodes', [])

        # Récupérer les VMs du nœud
        vm_list = []
        try:
            client = mgr.get(cluster_id)
            if client:
                resources = client.cluster_resources('vm')
                vm_list = [r for r in resources if r.get('node') == node]
        except Exception:
            pass

        if not vm_list:
            # Demo: 3 VMs
            vm_list = [
                {'vmid': 100, 'type': 'qemu', 'node': node, 'name': 'nginx-prod'},
                {'vmid': 101, 'type': 'qemu', 'node': node, 'name': 'postgres-db'},
                {'vmid': 200, 'type': 'lxc',  'node': node, 'name': 'nginx-ct'},
            ]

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
    try:
        sessions = db.list_maintenance_sessions(cluster_id)
        for s in sessions:
            s['vm_migrations'] = json.loads(s.get('vm_migrations', '[]'))
            s['target_nodes'] = json.loads(s.get('target_nodes', '[]'))
        return jsonify(sessions)
    except Exception as e:
        return jsonify([]), 200
