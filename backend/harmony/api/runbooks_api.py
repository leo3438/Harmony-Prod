# -*- coding: utf-8 -*-
from flask import Blueprint, request, jsonify
from harmony import db

bp = Blueprint('runbooks', __name__, url_prefix='/api/runbooks')

DEMO_RUNBOOKS = [
    {'id':'rb-001','title':'Redémarrage nœud Proxmox','category':'maintenance',
     'description':'Procédure de redémarrage propre d\'un nœud Proxmox avec migration préalable des VMs.',
     'tags':'maintenance,node,reboot',
     'content':'## Pré-requis\n- Accès SSH root sur le nœud\n- Au moins 2 nœuds disponibles\n\n## Étapes\n\n### 1. Migrer les VMs\n```bash\n# Lister les VMs sur le nœud\nqm list\n# Migrer chaque VM running\nqm migrate <vmid> <target-node> --online\n```\n\n### 2. Mettre en maintenance\n```bash\nha-manager crm-command node-maintenance enable <node>\n```\n\n### 3. Redémarrer\n```bash\nreboot\n```\n\n### 4. Vérification post-reboot\n- Vérifier que le nœud est online dans le cluster\n- Vérifier les services PVE : `systemctl status pve-cluster`\n- Désactiver la maintenance : `ha-manager crm-command node-maintenance disable <node>`',
     'created_at':'2024-01-15T10:00:00','updated_at':'2024-03-10T14:00:00'},
    {'id':'rb-002','title':'Restauration VM depuis backup','category':'recovery',
     'description':'Restaurer une VM depuis un backup PBS ou PVE.',
     'tags':'backup,restore,recovery',
     'content':'## Pré-requis\n- Accès au stockage backup\n- VMID cible disponible\n\n## Étapes\n\n### 1. Identifier le backup\n```bash\npvesm list <storage> --content backup\n```\n\n### 2. Restaurer\n```bash\nqmrestore <storage>:<backup-file> <new-vmid> --storage <target-storage>\n```\n\n### 3. Vérifier la VM\n```bash\nqm config <vmid>\nqm start <vmid>\n```',
     'created_at':'2024-02-01T09:00:00','updated_at':'2024-02-01T09:00:00'},
    {'id':'rb-003','title':'Réponse à incident — VM non démarrable','category':'incident',
     'description':'Procédure de diagnostic et résolution quand une VM refuse de démarrer.',
     'tags':'incident,vm,debug',
     'content':'## Diagnostic initial\n\n### 1. Vérifier les logs\n```bash\njournalctl -u pve-guests.service\nqm showcmd <vmid> --pretty\n```\n\n### 2. Vérifier le stockage\n```bash\npvesm status\nqm config <vmid> | grep -E \"(scsi|virtio|ide)\"\n```\n\n### 3. Vérifier la RAM disponible\n```bash\nfree -h\n```\n\n## Résolutions courantes\n\n- **Disque non trouvé** : Vérifier les volumes `pvesm scan <storage>`\n- **RAM insuffisante** : Réduire la RAM ou migrer la VM\n- **Erreur réseau** : Vérifier `ip link show vmbr0`',
     'created_at':'2024-03-05T11:00:00','updated_at':'2024-04-12T16:30:00'},
]


@bp.route('', methods=['GET'])
def list_rbs():
    rbs = db.list_runbooks()
    return jsonify(rbs if rbs else DEMO_RUNBOOKS)


@bp.route('/<rb_id>', methods=['GET'])
def get_rb(rb_id: str):
    rb = db.get_runbook(rb_id)
    if not rb:
        demo = next((r for r in DEMO_RUNBOOKS if r['id'] == rb_id), None)
        if demo:
            return jsonify(demo)
        return jsonify({'error': 'not found'}), 404
    return jsonify(rb)


@bp.route('', methods=['POST'])
def create_rb():
    data = request.json or {}
    if not data.get('title'):
        return jsonify({'error': 'title required'}), 400
    rb = db.save_runbook(data)
    return jsonify(rb), 201


@bp.route('/<rb_id>', methods=['PUT'])
def update_rb(rb_id: str):
    data = request.json or {}
    data['id'] = rb_id
    return jsonify(db.save_runbook(data))


@bp.route('/<rb_id>', methods=['DELETE'])
def delete_rb(rb_id: str):
    db.delete_runbook(rb_id)
    return jsonify({'ok': True})
