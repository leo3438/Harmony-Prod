# -*- coding: utf-8 -*-
import uuid, datetime
from flask import Blueprint, request, jsonify
import logging

logger = logging.getLogger('harmony.api.cmdb')
bp = Blueprint('cmdb', __name__, url_prefix='/api/cmdb')

# In-memory store (remplacé par DB en production)
_STORE: dict = {}

DEMO_ENTRIES = [
    {'id':'cm1','vmid':100,'vm_name':'nginx-prod','cluster_id':'pve-prod','os':'Debian 12 Bookworm',
     'kernel':'6.1.0-28-amd64','ip':'10.0.0.100','fqdn':'nginx.prod.internal',
     'owner':'Équipe Web','env':'production','criticality':'high','sla_target':99.9,
     'contacts':'web-team@company.com','dependencies':'db-master,redis-prod',
     'description':'Reverse proxy principal, load balancer Nginx','tags':'web,nginx,prod',
     'notes':'Renouveler le cert SSL avant le 2026-12-31','updated_at':'2026-05-01T00:00:00'},
    {'id':'cm2','vmid':101,'vm_name':'db-master','cluster_id':'pve-prod','os':'Debian 12 Bookworm',
     'kernel':'6.1.0-28-amd64','ip':'10.0.0.101','fqdn':'db.prod.internal',
     'owner':'Équipe Backend','env':'production','criticality':'critical','sla_target':99.99,
     'contacts':'backend@company.com','dependencies':'',
     'description':'Base PostgreSQL principale, 150 Go de données','tags':'db,postgres,prod',
     'notes':'Réplication vers db-replica active','updated_at':'2026-05-15T00:00:00'},
    {'id':'cm3','vmid':200,'vm_name':'mail-relay','cluster_id':'pve-prod','os':'Ubuntu 22.04 LTS',
     'kernel':'5.15.0-105-generic','ip':'10.0.0.200','fqdn':'mail.prod.internal',
     'owner':'Équipe Infra','env':'production','criticality':'medium','sla_target':99.5,
     'contacts':'infra@company.com','dependencies':'',
     'description':'Relais SMTP Postfix, 500 emails/jour','tags':'mail,postfix,prod',
     'notes':'','updated_at':'2026-04-20T00:00:00'},
]


@bp.route('', methods=['GET'])
def list_entries():
    q = request.args.get('q', '').lower()
    entries = list(_STORE.values()) or DEMO_ENTRIES
    if q:
        entries = [e for e in entries if q in e.get('vm_name','').lower() or q in e.get('tags','').lower() or q in e.get('owner','').lower()]
    return jsonify(entries)


@bp.route('/<entry_id>', methods=['GET'])
def get_entry(entry_id: str):
    e = _STORE.get(entry_id) or next((d for d in DEMO_ENTRIES if d['id'] == entry_id), None)
    if not e:
        return jsonify({'error': 'not found'}), 404
    return jsonify(e)


@bp.route('', methods=['POST'])
def create_entry():
    data = request.json or {}
    data['id'] = str(uuid.uuid4())[:8]
    data['updated_at'] = datetime.datetime.utcnow().isoformat()
    _STORE[data['id']] = data
    return jsonify(data), 201


@bp.route('/<entry_id>', methods=['PUT'])
def update_entry(entry_id: str):
    data = request.json or {}
    data['id'] = entry_id
    data['updated_at'] = datetime.datetime.utcnow().isoformat()
    _STORE[entry_id] = data
    return jsonify(data)


@bp.route('/<entry_id>', methods=['DELETE'])
def delete_entry(entry_id: str):
    _STORE.pop(entry_id, None)
    return jsonify({'ok': True})
