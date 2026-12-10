# -*- coding: utf-8 -*-
"""
Harmony — API migration inter-serveur.

POST /api/migration/preflight         vérifications pré-migration
POST /api/migration/start             lancer la migration
GET  /api/migration/<job_id>/status   statut en temps réel
GET  /api/migration/jobs              historique
GET  /api/migration/target-options    noeuds/storages/bridges d'un cluster
"""

import time
import uuid
import logging
import threading
from datetime import datetime, timezone
from typing import Dict, Any

from flask import Blueprint, jsonify, request
from harmony.events import emitter
from harmony.proxmox import manager as mgr, PveApiError

logger = logging.getLogger('harmony.api.migration')
bp = Blueprint('migration', __name__, url_prefix='/api/migration')

_jobs: Dict[str, Dict[str, Any]] = {}
_jobs_lock = threading.Lock()


def _update_job(job_id: str, **kw):
    with _jobs_lock:
        if job_id in _jobs:
            _jobs[job_id].update(kw)


def _wait_task(client, node: str, upid: str, job_id: str, timeout: int = 3600):
    start = time.time()
    progress = 55
    while time.time() - start < timeout:
        time.sleep(4)
        try:
            s = client.task_status(node, upid)
            if s.get('status') == 'stopped':
                if s.get('exitstatus') == 'OK':
                    return
                raise RuntimeError(f"Tâche PVE échouée: {s.get('exitstatus')}")
            progress = min(progress + 2, 90)
            _update_job(job_id, progress=progress)
        except RuntimeError:
            raise
        except Exception as e:
            logger.debug(f'[task poll] {e}')
    raise RuntimeError(f'Timeout: tâche PVE {upid} non terminée en {timeout}s')


def _run_migration(job_id: str, p: dict):
    def step(msg, pct):
        _update_job(job_id, status='running', message=msg, progress=pct)
        logger.info(f'[migration:{job_id}] {pct}% — {msg}')

    event = {'cluster_id': p['src_cluster'], 'node': p['src_node'], 'vmid': p['vmid'], 'target_cluster': p['dst_cluster']}

    try:
        step('Connexion aux clusters…', 5)

        src = mgr.get(p['src_cluster'])
        dst = mgr.get(p['dst_cluster'])
        if not src:
            raise RuntimeError(f"Cluster source introuvable: {p['src_cluster']}")
        if not dst:
            raise RuntimeError(f"Cluster destination introuvable: {p['dst_cluster']}")

        step('Récupération du fingerprint TLS de la destination…', 15)
        fp = dst.get_tls_fingerprint()
        if not fp:
            raise RuntimeError(f'Impossible de récupérer le fingerprint TLS de {dst.host}')

        step('Construction du target-endpoint…', 25)
        target_endpoint = dst.build_target_endpoint(fp)

        dst_vmid = p.get('dst_vmid')
        if not dst_vmid:
            step('Calcul du VMID libre…', 30)
            try:
                dst_vmid = src.qemu_next_id()
            except Exception:
                dst_vmid = p['vmid']
        _update_job(job_id, dst_vmid=dst_vmid)

        step(f'Lancement remote_migrate → {dst.host} VMID {dst_vmid}…', 40)

        vm_type = p['vm_type']
        if vm_type == 'qemu':
            upid = src.qemu_remote_migrate(
                node=p['src_node'], vmid=p['vmid'],
                target_endpoint=target_endpoint,
                target_vmid=dst_vmid,
                target_storage=p['dst_storage'],
                target_bridge=p['dst_bridge'],
                online=p.get('online', True),
                delete=p.get('delete_source', True),
                bwlimit=p.get('bwlimit'),
            )
        else:
            upid = src.lxc_remote_migrate(
                node=p['src_node'], vmid=p['vmid'],
                target_endpoint=target_endpoint,
                target_vmid=dst_vmid,
                target_storage=p['dst_storage'],
                target_bridge=p['dst_bridge'],
                delete=p.get('delete_source', True),
                bwlimit=p.get('bwlimit'),
            )

        _update_job(job_id, pve_task=upid)
        step(f'Tâche PVE: {upid}', 50)

        if upid:
            step('Transfert en cours…', 55)
            _wait_task(src, p['src_node'], upid, job_id)

        _update_job(job_id, status='success',
                    message=f'Migration terminée → {dst.host} VMID {dst_vmid}',
                    progress=100,
                    completed_at=datetime.now(timezone.utc).isoformat())
        emitter.emit('migration.done', {**event, 'target_vmid': dst_vmid})

    except Exception as e:
        logger.error(f'[migration:{job_id}] {e}')
        _update_job(job_id, status='error', message=str(e),
                    completed_at=datetime.now(timezone.utc).isoformat())
        emitter.emit('migration.error', {**event, 'error': str(e)})


@bp.route('/preflight', methods=['POST'])
def preflight():
    b = request.get_json(silent=True) or {}
    checks = []

    def chk(name, ok, detail=''):
        checks.append({'name': name, 'ok': ok, 'detail': detail})

    src = mgr.get(b.get('src_cluster', ''))
    dst = mgr.get(b.get('dst_cluster', ''))
    chk('source_cluster',      src is not None, '' if src else 'Cluster source non connecté')
    chk('destination_cluster', dst is not None, '' if dst else 'Cluster destination non connecté')

    if not src or not dst:
        return jsonify({'ok': False, 'checks': checks})

    ok, msg = dst.ping()
    chk('destination_connectivity', ok, msg)

    fp = dst.get_tls_fingerprint()
    chk('tls_fingerprint', fp is not None, fp or 'Fingerprint indisponible')

    free_vmid = None
    try:
        free_vmid = src.qemu_next_id()
        chk('free_vmid', True, str(free_vmid))
    except Exception as e:
        chk('free_vmid', False, str(e))

    dst_node = b.get('dst_node', '')
    dst_storage = b.get('dst_storage', '')
    if dst_node and dst_storage:
        try:
            storages = dst.node_storage(dst_node)
            found = any(s.get('storage') == dst_storage for s in storages)
            chk('destination_storage', found, '' if found else f'{dst_storage} introuvable sur {dst_node}')
        except Exception as e:
            chk('destination_storage', False, str(e))

    try:
        v = src.version()
        chk('pve_version', True, f"PVE {v.get('version', '?')}")
    except Exception as e:
        chk('pve_version', False, str(e))

    dst_bridges = []
    if dst_node:
        try:
            net = dst.node_network(dst_node)
            dst_bridges = [n['iface'] for n in net if n.get('type') in ('bridge', 'OVSBridge')]
        except Exception:
            pass

    return jsonify({
        'ok': all(c['ok'] for c in checks),
        'checks': checks,
        'suggested_dst_vmid': free_vmid,
        'dst_bridges': dst_bridges,
    })


@bp.route('/start', methods=['POST'])
def start():
    b = request.get_json(silent=True) or {}
    required = ['src_cluster', 'src_node', 'vm_type', 'vmid',
                'dst_cluster', 'dst_node', 'dst_storage', 'dst_bridge']
    missing = [f for f in required if not b.get(f)]
    if missing:
        return jsonify({'error': f'Champs manquants: {", ".join(missing)}'}), 400

    try:
        b['vmid'] = int(b['vmid'])
    except (ValueError, TypeError):
        return jsonify({'error': 'vmid doit être un entier'}), 400

    job_id = str(uuid.uuid4())[:8]
    with _jobs_lock:
        _jobs[job_id] = {
            'job_id': job_id, 'status': 'pending',
            'message': 'En attente…', 'progress': 0,
            'created_at': datetime.now(timezone.utc).isoformat(),
            'completed_at': None, 'dst_vmid': None, 'pve_task': None,
        }

    threading.Thread(target=_run_migration, args=(job_id, b), daemon=True).start()
    return jsonify({'job_id': job_id, 'status': 'pending'})


@bp.route('/<job_id>/status', methods=['GET'])
def job_status(job_id):
    with _jobs_lock:
        job = _jobs.get(job_id)
    if not job:
        return jsonify({'error': 'Job introuvable'}), 404
    return jsonify(job)


@bp.route('/jobs', methods=['GET'])
def list_jobs():
    with _jobs_lock:
        jobs = sorted(_jobs.values(), key=lambda j: j['created_at'], reverse=True)
    return jsonify(list(jobs))


@bp.route('/target-options', methods=['GET'])
def target_options():
    cluster_id = request.args.get('cluster_id')
    node = request.args.get('node')
    if not cluster_id:
        return jsonify({'error': 'cluster_id requis'}), 400

    client = mgr.get(cluster_id)
    if not client:
        return jsonify({'error': f'Cluster {cluster_id} non connecté'}), 404

    try:
        pve_nodes = [n['node'] for n in (client.nodes() or [])]
    except Exception:
        pve_nodes = []

    result: Dict[str, Any] = {'nodes': pve_nodes}

    if node:
        try:
            result['storages'] = [
                {'storage': s['storage'], 'type': s.get('type', ''),
                 'avail': s.get('avail', 0), 'total': s.get('total', 0),
                 'content': s.get('content', ''), 'shared': bool(s.get('shared'))}
                for s in client.node_storage(node)
                if 'images' in (s.get('content') or '')
            ]
        except Exception:
            result['storages'] = []
        try:
            net = client.node_network(node)
            result['bridges'] = [n['iface'] for n in net if n.get('type') in ('bridge', 'OVSBridge')]
        except Exception:
            result['bridges'] = []

    return jsonify(result)
