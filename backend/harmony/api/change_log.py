# -*- coding: utf-8 -*-
import uuid, datetime
from flask import Blueprint, request, jsonify
import logging

logger = logging.getLogger('harmony.api.change_log')
bp = Blueprint('change_log', __name__, url_prefix='/api/changes')

_STORE: list = []

DEMO_CHANGES = [
    {'id':'ch1','ts':'2026-06-01T14:32:00','author':'admin','category':'config','severity':'low',
     'vm_name':'nginx-prod','cluster_id':'pve-prod','title':'Mise à jour nginx.conf',
     'description':'Ajout du header HSTS et optimisation des workers','status':'done','ticket':'INC-1042'},
    {'id':'ch2','ts':'2026-06-01T10:15:00','author':'deploy','category':'deploy','severity':'medium',
     'vm_name':'api-gateway','cluster_id':'pve-prod','title':'Déploiement v2.4.1',
     'description':'Mise en production de la nouvelle version API avec fix CVE-2026-1234','status':'done','ticket':'DEP-0089'},
    {'id':'ch3','ts':'2026-05-31T22:00:00','author':'admin','category':'security','severity':'high',
     'vm_name':'db-master','cluster_id':'pve-prod','title':'Patch sécurité PostgreSQL 15.7',
     'description':'Application du patch critique CVE-2026-0987 — redémarrage service requis','status':'done','ticket':'SEC-0234'},
    {'id':'ch4','ts':'2026-05-30T03:00:00','author':'cron','category':'maintenance','severity':'low',
     'vm_name':'ALL','cluster_id':'pve-prod','title':'Mise à jour système automatique',
     'description':'apt upgrade — 12 paquets mis à jour dont linux-image 6.1.0-28','status':'done','ticket':''},
    {'id':'ch5','ts':'2026-05-28T16:45:00','author':'admin','category':'network','severity':'medium',
     'vm_name':'nginx-prod','cluster_id':'pve-prod','title':'Ajout règle firewall',
     'description':'Ouverture port 9090 pour monitoring Prometheus (accès réseau interne uniquement)','status':'done','ticket':''},
    {'id':'ch6','ts':'2026-05-27T09:30:00','author':'alice','category':'config','severity':'low',
     'vm_name':'mail-relay','cluster_id':'pve-prod','title':'Rotation certificat SSL',
     'description':'Renouvellement Let\'s Encrypt — nouveau cert valide jusqu\'au 2026-08-27','status':'done','ticket':''},
]

CATEGORIES = ['config', 'deploy', 'security', 'maintenance', 'network', 'incident', 'backup']
SEVERITIES  = ['low', 'medium', 'high', 'critical']


@bp.route('', methods=['GET'])
def list_changes():
    cluster_id = request.args.get('cluster_id')
    vm_name    = request.args.get('vm_name')
    category   = request.args.get('category')
    entries    = _STORE if _STORE else DEMO_CHANGES
    if cluster_id: entries = [e for e in entries if e.get('cluster_id') == cluster_id or e.get('cluster_id') == 'ALL']
    if vm_name:    entries = [e for e in entries if e.get('vm_name') == vm_name or e.get('vm_name') == 'ALL']
    if category:   entries = [e for e in entries if e.get('category') == category]
    return jsonify(sorted(entries, key=lambda e: e['ts'], reverse=True))


@bp.route('', methods=['POST'])
def create_change():
    data = request.json or {}
    if not data.get('title'):
        return jsonify({'error': 'title required'}), 400
    data['id']     = str(uuid.uuid4())[:8]
    data['ts']     = datetime.datetime.utcnow().isoformat()
    data['status'] = data.get('status', 'done')
    _STORE.insert(0, data)
    return jsonify(data), 201


@bp.route('/<change_id>', methods=['PUT'])
def update_change(change_id: str):
    data = request.json or {}
    data['id'] = change_id
    for i, e in enumerate(_STORE):
        if e['id'] == change_id:
            _STORE[i] = data
            return jsonify(data)
    return jsonify(data)


@bp.route('/<change_id>', methods=['DELETE'])
def delete_change(change_id: str):
    global _STORE
    _STORE = [e for e in _STORE if e['id'] != change_id]
    return jsonify({'ok': True})
