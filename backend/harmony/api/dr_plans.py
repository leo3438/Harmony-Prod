# -*- coding: utf-8 -*-
import uuid, datetime, json
from flask import Blueprint, request, jsonify
from harmony import db

bp = Blueprint('dr_plans', __name__, url_prefix='/api/dr-plans')

DEMO_PLANS = [
    {
        'id': 'dr-demo-1', 'name': 'Plan reprise production',
        'description': 'Procédure de reprise du cluster production après sinistre',
        'rto_minutes': 60, 'rpo_minutes': 30, 'priority': 'critical',
        'steps': '1. Alerter l\'équipe on-call\n2. Évaluer l\'étendue du sinistre\n3. Activer le site de reprise DR\n4. Restaurer les VMs critiques depuis les sauvegardes\n5. Vérifier la connectivité réseau\n6. Basculer le DNS vers le site DR\n7. Valider les services applicatifs\n8. Informer les parties prenantes',
        'vm_names': 'nginx-prod,db-master,api-gateway',
        'responsible': 'Équipe SRE', 'last_tested': '2026-05-15T14:00:00',
        'test_result': 'pass', 'created_at': '2026-01-01T00:00:00'
    },
    {
        'id': 'dr-demo-2', 'name': 'Plan perte datacenter',
        'description': 'Reprise complète en cas de perte totale du datacenter principal',
        'rto_minutes': 240, 'rpo_minutes': 60, 'priority': 'high',
        'steps': '1. Déclarer l\'incident majeur\n2. Activer le PCA\n3. Contacter le prestataire DR\n4. Restaurer depuis les sauvegardes offsite\n5. Reconfigurer les équipements réseau\n6. Tester l\'accès utilisateurs',
        'vm_names': 'tous les serveurs critiques',
        'responsible': 'DSI', 'last_tested': None,
        'test_result': None, 'created_at': '2026-02-01T00:00:00'
    },
]


def _row_to_plan(p: dict) -> dict:
    if not p:
        return p
    return p


@bp.route('', methods=['GET'])
def list_plans():
    plans = db.list_dr_plans()
    return jsonify(plans if plans else DEMO_PLANS)


@bp.route('/<plan_id>', methods=['GET'])
def get_plan(plan_id: str):
    p = db.get_dr_plan(plan_id)
    if not p:
        demo = next((d for d in DEMO_PLANS if d['id'] == plan_id), None)
        if demo:
            return jsonify(demo)
        return jsonify({'error': 'not found'}), 404
    return jsonify(p)


@bp.route('', methods=['POST'])
def create_plan():
    data = request.json or {}
    if not data.get('name'):
        return jsonify({'error': 'name required'}), 400
    data['id'] = str(uuid.uuid4())
    data['created_at'] = datetime.datetime.utcnow().isoformat()
    data.setdefault('test_result', None)
    data.setdefault('last_tested', None)
    try:
        p = db.save_dr_plan(data)
        return jsonify(p), 201
    except Exception:
        return jsonify(data), 201


@bp.route('/<plan_id>', methods=['PUT'])
def update_plan(plan_id: str):
    data = request.json or {}
    data['id'] = plan_id
    try:
        p = db.save_dr_plan(data)
        return jsonify(p)
    except Exception:
        data.setdefault('created_at', datetime.datetime.utcnow().isoformat())
        return jsonify(data)


@bp.route('/<plan_id>/test', methods=['POST'])
def test_plan(plan_id: str):
    try:
        db.update_dr_plan_tested(plan_id)
    except Exception:
        pass
    return jsonify({'ok': True, 'message': 'Plan marqué comme testé'})


@bp.route('/<plan_id>', methods=['DELETE'])
def delete_plan(plan_id: str):
    try:
        db.delete_dr_plan(plan_id)
    except Exception:
        pass
    return jsonify({'ok': True})
