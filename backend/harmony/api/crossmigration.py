# -*- coding: utf-8 -*-
"""
Harmony — API REST pour les migrations inter-hyperviseur.

Endpoints :
  GET    /api/cross-migrations           — lister les jobs
  POST   /api/cross-migrations           — créer un job
  GET    /api/cross-migrations/<id>      — détail d'un job
  DELETE /api/cross-migrations/<id>      — supprimer un job
  GET    /api/cross-migrations/strategies — stratégies disponibles
"""

import json
import uuid
import logging
from datetime import datetime

from flask import Blueprint, request, jsonify

from harmony import db
from harmony.proxmox import manager as mgr

log = logging.getLogger('harmony.migration')
bp = Blueprint('crossmigration', __name__)


# ── Helpers ───────────────────────────────────────────────────────────────────

def _enrich(job: dict) -> dict:
    """Parse les champs JSON sérialisés d'un job."""
    j = dict(job)
    j['steps'] = json.loads(j.get('steps') or '[]')
    j['network_mapping'] = json.loads(j.get('network_mapping') or '{}')
    j['options'] = json.loads(j.get('options') or '{}')
    return j


def _detect_strategy(data: dict) -> str:
    """
    Détermine automatiquement la stratégie de migration en fonction
    des types de clusters source et destination.
    """
    src_cluster = data.get('source_cluster')
    dst_cluster = data.get('target_cluster')

    src_client = mgr.get(src_cluster)
    dst_client = mgr.get(dst_cluster)

    src_type = (
        src_client.get_type()
        if src_client
        else data.get('source_type', 'proxmox')
    )
    dst_type = (
        dst_client.get_type()
        if dst_client
        else data.get('target_type', 'proxmox')
    )

    strategy = f'{src_type}_to_{dst_type}'
    return strategy


# ── Routes ────────────────────────────────────────────────────────────────────

@bp.get('/api/cross-migrations/strategies')
def list_strategies():
    """Liste les stratégies de migration disponibles."""
    from harmony.migration.strategies import available_strategies
    return jsonify({'strategies': available_strategies()})


@bp.get('/api/cross-migrations')
def list_jobs():
    """Liste les jobs de migration inter-hyperviseur."""
    limit = int(request.args.get('limit', 50))
    jobs = db.list_cross_migrations(limit=limit)
    return jsonify({'jobs': [_enrich(j) for j in jobs]})


@bp.post('/api/cross-migrations')
def create_job():
    """
    Crée un nouveau job de migration.

    Body JSON :
    {
      "source_cluster": "cluster-src",
      "source_vmid": "vm-101",
      "source_node": "esxi-host1",
      "source_type": "vmware",          // optionnel si cluster connu
      "target_cluster": "cluster-dst",
      "target_vmid": 200,
      "target_node": "pve-node1",
      "target_storage": "local-lvm",
      "network_mapping": {"VM Network": "vmbr0"},
      "options": {"start_after": false},
      "strategy": "vmware_to_proxmox"   // optionnel, auto-détecté sinon
    }
    """
    data = request.json
    if not data:
        return jsonify({'error': 'Corps JSON requis'}), 400

    required = ['source_cluster', 'source_vmid', 'target_cluster',
                 'target_vmid', 'target_node', 'target_storage']
    missing = [f for f in required if not data.get(f)]
    if missing:
        return jsonify({'error': f'Champs manquants: {", ".join(missing)}'}), 400

    # Déterminer la stratégie
    strategy = data.get('strategy') or _detect_strategy(data)

    # Vérifier que la stratégie existe
    try:
        from harmony.migration.strategies import get_strategy
        get_strategy(strategy)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400

    # Déterminer source_node et source_type
    source_node = data.get('source_node', '')
    source_type = data.get('source_type', 'proxmox')
    src_client = mgr.get(data['source_cluster'])
    if src_client:
        source_type = src_client.get_type()

    now = datetime.utcnow().isoformat()
    job = {
        'id': str(uuid.uuid4()),
        'status': 'pending',
        'source_cluster': data['source_cluster'],
        'source_vmid': str(data['source_vmid']),
        'source_node': source_node,
        'source_type': source_type,
        'target_cluster': data['target_cluster'],
        'target_vmid': int(data['target_vmid']),
        'target_node': data['target_node'],
        'target_storage': data['target_storage'],
        'strategy': strategy,
        'network_mapping': json.dumps(data.get('network_mapping') or {}),
        'options': json.dumps(data.get('options') or {}),
        'steps': json.dumps([]),
        'error': None,
        'created_at': now,
        'updated_at': now,
    }
    db.save_cross_migration(job)
    log.info(f'[migration] Job créé: {job["id"]} ({strategy})')
    return jsonify({'job': _enrich(job)}), 201


@bp.get('/api/cross-migrations/<job_id>')
def get_job(job_id: str):
    """Retourne le détail d'un job de migration."""
    job = db.get_cross_migration(job_id)
    if not job:
        return jsonify({'error': 'Job introuvable'}), 404
    return jsonify({'job': _enrich(job)})


@bp.delete('/api/cross-migrations/<job_id>')
def delete_job(job_id: str):
    """Supprime un job de migration (ne peut pas annuler un job en cours)."""
    job = db.get_cross_migration(job_id)
    if not job:
        return jsonify({'error': 'Job introuvable'}), 404
    if job.get('status') == 'running':
        return jsonify({'error': 'Impossible de supprimer un job en cours'}), 409
    db.delete_cross_migration(job_id)
    return jsonify({'ok': True})
