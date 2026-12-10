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
from harmony.api.errors import report_errors
from harmony.events import emitter
from harmony.proxmox import manager as mgr

logger = logging.getLogger('harmony.api.migration')
bp = Blueprint('migration', __name__, url_prefix='/api/migration')
report_errors(bp)

POLL_SECONDS = 4
MAX_MISSES = 75  # 5 minutes sans réponse

_jobs: Dict[str, Dict[str, Any]] = {}
_jobs_lock = threading.Lock()


def _update_job(job_id: str, **kw):
    with _jobs_lock:
        if job_id in _jobs:
            _jobs[job_id].update(kw)


class _LostTrack(Exception):
    """Proxmox ne répond plus : le sort de la migration est inconnu."""


def _wait_task(client, node: str, upid: str, job_id: str) -> bool:
    """Attend la fin de la tâche, aussi longue soit-elle. Renvoie True s'il y a des avertissements."""
    progress, misses = 55, 0
    while True:
        time.sleep(POLL_SECONDS)
        try:
            s = client.task_status(node, upid)
            misses = 0
        except Exception as e:
            logger.debug(f'[task poll] {e}')
            misses += 1
            if misses >= MAX_MISSES:
                raise _LostTrack("Proxmox ne répond plus : la migration continue peut-être, "
                                 f"à vérifier sur Proxmox avant de recommencer ({e})")
            continue
        if s.get('status') == 'stopped':
            result = s.get('exitstatus') or 'résultat inconnu'
            if result == 'OK' or result.startswith('WARNINGS'):
                return result != 'OK'
            raise RuntimeError(f'Tâche PVE échouée: {result}')
        progress = min(progress + 2, 90)
        _update_job(job_id, progress=progress)


def _bwlimit(p: dict):
    """Limite de débit pour Proxmox, en Kio/s (l'API de Harmony la reçoit en Mio/s)."""
    return p['bwlimit'] * 1024 if p.get('bwlimit') else None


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
        host = dst.migration_host(p['dst_node'])
        fp = dst.get_tls_fingerprint(host)
        if not fp:
            raise RuntimeError(f'Impossible de récupérer le fingerprint TLS de {host}')

        step('Construction du target-endpoint…', 25)
        target_endpoint = dst.build_target_endpoint(fp, host)

        # Le VMID doit être libre sur la destination, pas sur la source
        step('Vérification du VMID…', 30)
        dst_vmid = dst.qemu_next_id(p.get('dst_vmid'))
        _update_job(job_id, dst_vmid=dst_vmid)

        step(f'Lancement remote_migrate → {p["dst_node"]} VMID {dst_vmid}…', 40)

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
                bwlimit=_bwlimit(p),
            )
        else:
            upid = src.lxc_remote_migrate(
                node=p['src_node'], vmid=p['vmid'],
                target_endpoint=target_endpoint,
                target_vmid=dst_vmid,
                target_storage=p['dst_storage'],
                target_bridge=p['dst_bridge'],
                delete=p.get('delete_source', True),
                bwlimit=_bwlimit(p),
            )

        _update_job(job_id, pve_task=upid)
        step(f'Tâche PVE: {upid}', 50)

        if not upid:
            raise RuntimeError("Proxmox n'a pas lancé la tâche")
        step('Transfert en cours…', 55)
        warnings = _wait_task(src, p['src_node'], upid, job_id)

        _update_job(job_id, status='success',
                    message=f'Migration terminée → {p["dst_node"]} VMID {dst_vmid}'
                            + (' — avec des avertissements, à lire dans la tâche Proxmox' if warnings else ''),
                    progress=100,
                    completed_at=datetime.now(timezone.utc).isoformat())
        emitter.emit('migration.done', {**event, 'target_vmid': dst_vmid})

    except Exception as e:
        logger.error(f'[migration:{job_id}] {e}')
        _update_job(job_id, status='error', message=str(e),
                    completed_at=datetime.now(timezone.utc).isoformat())
        emitter.emit('migration.error', {**event, 'error': str(e)})


def _bridges(client, node: str) -> list:
    return [n['iface'] for n in client.node_network(node) if n.get('type') in ('bridge', 'OVSBridge')]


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

    chk('api_token', dst.has_api_token(),
        '' if dst.has_api_token() else "Ajouter le cluster de destination avec un jeton d'API")

    dst_node = b.get('dst_node', '')
    try:
        host = dst.migration_host(dst_node)
        chk('destination_node', True, host)
        fp = dst.get_tls_fingerprint(host)
        chk('tls_fingerprint', fp is not None, fp or f'{host} injoignable')
    except Exception as e:
        chk('destination_node', False, str(e))

    free_vmid = None
    try:
        free_vmid = dst.qemu_next_id()
        chk('free_vmid', True, str(free_vmid))
    except Exception as e:
        chk('free_vmid', False, str(e))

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

    dst_bridge = b.get('dst_bridge', '')
    try:
        found = dst_bridge in _bridges(dst, dst_node)
        chk('destination_bridge', found, '' if found else f'{dst_bridge or "Aucun pont"} introuvable sur {dst_node}')
    except Exception as e:
        chk('destination_bridge', False, str(e))

    return jsonify({
        'ok': all(c['ok'] for c in checks),
        'checks': checks,
        'suggested_dst_vmid': free_vmid,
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
    bwlimit = b.get('bwlimit')
    if bwlimit is not None and (type(bwlimit) is not int or bwlimit < 1):
        return jsonify({'error': 'La limite de débit doit être un nombre entier de Mio/s'}), 400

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

    # Les erreurs de Proxmox remontent : une liste vide ferait croire qu'il n'y a rien
    result: Dict[str, Any] = {'nodes': [n['node'] for n in client.nodes() or []]}
    if node:
        result['storages'] = [
            {'storage': s['storage'], 'type': s.get('type', ''),
             'avail': s.get('avail', 0), 'total': s.get('total', 0),
             'content': s.get('content', ''), 'shared': bool(s.get('shared'))}
            for s in client.node_storage(node)
            if {'images', 'rootdir'} & set((s.get('content') or '').split(','))
        ]
        result['bridges'] = _bridges(client, node)
    return jsonify(result)
