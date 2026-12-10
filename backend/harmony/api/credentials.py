# -*- coding: utf-8 -*-
"""Blueprint credentials — coffre-fort de credentials AES-256."""
import uuid
import time
import logging
from datetime import datetime, timezone

from flask import Blueprint, request, jsonify
from harmony import db

bp = Blueprint('credentials', __name__)
logger = logging.getLogger('harmony.api.credentials')


def _utcnow():
    return datetime.now(timezone.utc).isoformat()


@bp.route('/api/credentials', methods=['GET'])
def list_creds():
    try:
        type_filter = request.args.get('type')
        creds = db.list_credentials(type_filter)
        return jsonify(creds)
    except Exception as e:
        logger.exception(e)
        return jsonify([]), 200


@bp.route('/api/credentials', methods=['POST'])
def create_cred():
    try:
        data = request.get_json() or {}
        cred = {
            'id': str(uuid.uuid4()),
            'name': data.get('name', ''),
            'type': data.get('type', 'custom'),
            'host': data.get('host', ''),
            'port': int(data.get('port', 22)),
            'username': data.get('username', ''),
            'secret': data.get('secret', ''),
            'description': data.get('description', ''),
            'tags': data.get('tags', ''),
            'created_at': _utcnow(),
        }
        db.save_credential(cred)
        pub = db.get_credential_public(cred['id'])
        return jsonify(pub), 201
    except Exception as e:
        logger.exception(e)
        return jsonify({'error': str(e)}), 500


@bp.route('/api/credentials/<cred_id>', methods=['GET'])
def get_cred(cred_id):
    try:
        c = db.get_credential_public(cred_id)
        if not c:
            return jsonify({'error': 'not found'}), 404
        return jsonify(c)
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/api/credentials/<cred_id>', methods=['PUT'])
def update_cred(cred_id):
    try:
        existing = db.get_credential(cred_id)
        if not existing:
            return jsonify({'error': 'not found'}), 404
        data = request.get_json() or {}
        # Si secret = '***', on garde l'ancien
        if data.get('secret') == '***':
            data['secret'] = existing['secret']
        existing.update({k: v for k, v in data.items() if k not in ('id', 'created_at')})
        db.save_credential(existing)
        return jsonify(db.get_credential_public(cred_id))
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/api/credentials/<cred_id>', methods=['DELETE'])
def delete_cred(cred_id):
    try:
        db.delete_credential(cred_id)
        return jsonify({'ok': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@bp.route('/api/credentials/<cred_id>/test', methods=['POST'])
def test_cred(cred_id):
    try:
        cred = db.get_credential(cred_id)
        if not cred:
            return jsonify({'success': False, 'message': 'Credential introuvable'}), 404

        ctype = cred.get('type', 'custom')
        start = time.time()

        if ctype in ('ssh_password', 'ssh_key', 'pfsense'):
            try:
                import paramiko
                ssh = paramiko.SSHClient()
                ssh.set_missing_host_key_policy(paramiko.AutoAddPolicy())
                kwargs = {
                    'hostname': cred['host'],
                    'port': int(cred.get('port', 22)),
                    'username': cred.get('username', 'root'),
                    'timeout': 10,
                    'allow_agent': False,
                    'look_for_keys': False,
                }
                if ctype == 'ssh_key':
                    import io
                    pkey = paramiko.RSAKey.from_private_key(io.StringIO(cred['secret']))
                    kwargs['pkey'] = pkey
                else:
                    kwargs['password'] = cred['secret']
                ssh.connect(**kwargs)
                stdin, stdout, stderr = ssh.exec_command('echo ok')
                out = stdout.read().decode().strip()
                ssh.close()
                latency = int((time.time() - start) * 1000)
                db.update_credential_last_used(cred_id)
                if out == 'ok':
                    return jsonify({'success': True, 'message': 'Connexion SSH réussie', 'latency_ms': latency})
                return jsonify({'success': False, 'message': f'Réponse inattendue: {out}', 'latency_ms': latency})
            except ImportError:
                return jsonify({'success': False, 'message': 'paramiko non installé', 'latency_ms': 0})
            except Exception as e:
                latency = int((time.time() - start) * 1000)
                return jsonify({'success': False, 'message': str(e), 'latency_ms': latency})

        elif ctype == 'api_token':
            try:
                import requests as req
                host = cred['host'].rstrip('/')
                if not host.startswith('http'):
                    host = f'https://{host}'
                r = req.get(f'{host}/api', headers={'Authorization': f'Bearer {cred["secret"]}'}, timeout=10, verify=False)
                latency = int((time.time() - start) * 1000)
                db.update_credential_last_used(cred_id)
                return jsonify({'success': r.status_code < 400, 'message': f'HTTP {r.status_code}', 'latency_ms': latency})
            except Exception as e:
                latency = int((time.time() - start) * 1000)
                return jsonify({'success': False, 'message': str(e), 'latency_ms': latency})

        else:
            return jsonify({'success': True, 'message': 'Credential custom (non testable)', 'latency_ms': 0})

    except Exception as e:
        logger.exception(e)
        return jsonify({'success': False, 'message': str(e)}), 500
