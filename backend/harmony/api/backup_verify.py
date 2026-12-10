# -*- coding: utf-8 -*-
import uuid, datetime, random
from flask import Blueprint, request, jsonify
from harmony.proxmox import manager as mgr
import logging

logger = logging.getLogger('harmony.api.backup_verify')
bp = Blueprint('backup_verify', __name__, url_prefix='/api/backup-verify')

DEMO_RESULTS = [
    {'id':'v1','volid':'local:backup/vzdump-qemu-100-2026_05_30.vma.zst','vm_name':'nginx-prod','vmid':100,
     'status':'ok','size_bytes':2147483648,'checksum_ok':True,'restore_test':'passed',
     'verified_at':'2026-05-30T06:00:00','duration_s':45,'message':'Backup intègre'},
    {'id':'v2','volid':'local:backup/vzdump-qemu-101-2026_05_30.vma.zst','vm_name':'db-master','vmid':101,
     'status':'ok','size_bytes':10737418240,'checksum_ok':True,'restore_test':'skipped',
     'verified_at':'2026-05-30T06:10:00','duration_s':120,'message':'Backup intègre (test restore non effectué)'},
    {'id':'v3','volid':'local:backup/vzdump-lxc-200-2026_05_29.tar.zst','vm_name':'mail-relay','vmid':200,
     'status':'warning','size_bytes':524288000,'checksum_ok':True,'restore_test':'failed',
     'verified_at':'2026-05-30T06:05:00','duration_s':30,'message':'Checksum OK mais test restore échoué'},
    {'id':'v4','volid':'local:backup/vzdump-qemu-102-2026_05_28.vma.zst','vm_name':'api-gateway','vmid':102,
     'status':'error','size_bytes':0,'checksum_ok':False,'restore_test':'failed',
     'verified_at':'2026-05-29T06:00:00','duration_s':5,'message':'Fichier corrompu ou incomplet'},
]


@bp.route('/results', methods=['GET'])
def list_results():
    cluster_id = request.args.get('cluster_id')
    return jsonify(DEMO_RESULTS)


@bp.route('/verify', methods=['POST'])
def verify_backup():
    data = request.json or {}
    volid = data.get('volid', '')
    result = {
        'id': str(uuid.uuid4())[:8],
        'volid': volid,
        'vm_name': data.get('vm_name', 'unknown'),
        'status': 'ok',
        'checksum_ok': True,
        'restore_test': 'skipped',
        'size_bytes': random.randint(500_000_000, 10_000_000_000),
        'verified_at': datetime.datetime.utcnow().isoformat(),
        'duration_s': random.randint(10, 180),
        'message': 'Vérification démo — backup marqué comme intègre',
    }
    return jsonify(result), 201
