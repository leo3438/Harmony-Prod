# -*- coding: utf-8 -*-
"""
Harmony — API scripts post-install (SSH + cloud-init).

GET    /api/postinstall/scripts
POST   /api/postinstall/scripts
DELETE /api/postinstall/scripts/<id>

POST   /api/clusters/<cid>/vms/<vmtype>/<vmid>/postinstall/run
GET    /api/clusters/<cid>/vms/<vmtype>/<vmid>/postinstall/jobs
GET    /api/postinstall/jobs?cluster_id=&limit=   historique, toutes VM confondues
GET    /api/postinstall/jobs/<job_id>
"""

import logging
import uuid
import threading
import datetime

from flask import Blueprint, jsonify, request
from harmony import db, trust
from harmony.api.errors import report_errors

logger = logging.getLogger('harmony.api.postinstall')
bp = Blueprint('postinstall', __name__)
report_errors(bp)


# ── SSH job runner ────────────────────────────────────────────────────────────

def _run_ssh_job(job_id: str, host: str, port: int, user: str,
                 password: str, key_str: str, script: str):
    try:
        import paramiko
        import io

        client = trust.ssh_client()
        if key_str:
            pkey = paramiko.RSAKey.from_private_key(io.StringIO(key_str))
            client.connect(host, port=port, username=user, pkey=pkey, timeout=30)
        else:
            client.connect(host, port=port, username=user, password=password, timeout=30)

        _stdin, stdout, stderr = client.exec_command(script, timeout=300)
        out = stdout.read().decode(errors='replace')
        err = stderr.read().decode(errors='replace')
        exit_code = stdout.channel.recv_exit_status()
        client.close()

        status = 'success' if exit_code == 0 else 'error'
        db.update_postinstall_job(
            job_id, status=status, output=out, error=err,
            finished_at=datetime.datetime.utcnow().isoformat()
        )
    except ImportError:
        db.update_postinstall_job(
            job_id, status='error',
            error='paramiko non installé (pip install paramiko)',
            finished_at=datetime.datetime.utcnow().isoformat()
        )
    except Exception as e:
        db.update_postinstall_job(
            job_id, status='error', error=str(e),
            finished_at=datetime.datetime.utcnow().isoformat()
        )


# ── Scripts CRUD ──────────────────────────────────────────────────────────────

@bp.route('/api/postinstall/scripts', methods=['GET'])
def list_scripts():
    try:
        scripts = db.list_postinstall_scripts()
        return jsonify({'scripts': scripts})
    except Exception as e:
        logger.warning(f'[postinstall] list_scripts: {e}')
        return jsonify({'scripts': []})


@bp.route('/api/postinstall/scripts', methods=['POST'])
def create_script():
    body = request.get_json(silent=True) or {}
    name = body.get('name', '').strip()
    content = body.get('content', '').strip()
    if not name or not content:
        return jsonify({'error': 'name et content requis'}), 400

    script = {
        'id': str(uuid.uuid4()),
        'name': name,
        'content': content,
        'type': body.get('type', 'shell'),
        'created_at': datetime.datetime.utcnow().isoformat(),
    }
    try:
        db.save_postinstall_script(script)
        return jsonify(script), 201
    except Exception as e:
        logger.warning(f'[postinstall] create_script: {e}')
        return jsonify({'error': str(e)}), 500


@bp.route('/api/postinstall/scripts/<script_id>', methods=['DELETE'])
def delete_script(script_id: str):
    try:
        db.delete_postinstall_script(script_id)
        return jsonify({'status': 'deleted'})
    except Exception as e:
        logger.warning(f'[postinstall] delete_script: {e}')
        return jsonify({'error': str(e)}), 500


# ── Run post-install ──────────────────────────────────────────────────────────

@bp.route('/api/clusters/<cluster_id>/vms/<vmtype>/<int:vmid>/postinstall/run', methods=['POST'])
def run_postinstall(cluster_id: str, vmtype: str, vmid: int):
    body = request.get_json(silent=True) or {}
    method = body.get('method', 'ssh')
    node = body.get('node', '')

    # Résoudre le script
    script_id = body.get('script_id')
    script_content = body.get('script_content', '')
    script_name = body.get('script_name', 'inline')

    if script_id:
        s = db.get_postinstall_script(script_id)
        if s:
            script_content = s['content']
            script_name = s['name']

    if not script_content:
        return jsonify({'error': 'script_id ou script_content requis'}), 400

    job_id = str(uuid.uuid4())
    job = {
        'id': job_id,
        'cluster_id': cluster_id,
        'vmid': vmid,
        'node': node,
        'script_id': script_id or '',
        'script_name': script_name,
        'method': method,
        'status': 'running',
        'output': '',
        'error': '',
        'started_at': datetime.datetime.utcnow().isoformat(),
        'finished_at': None,
    }

    try:
        db.save_postinstall_job(job)
    except Exception as e:
        logger.warning(f'[postinstall] save_job: {e}')

    if method == 'ssh':
        host = body.get('ssh_host', '')
        port = int(body.get('ssh_port', 22))
        user = body.get('ssh_user', 'root')
        password = body.get('ssh_password', '')
        key_str = body.get('ssh_key', '')

        if not host:
            db.update_postinstall_job(job_id, status='error', error='ssh_host requis',
                                      finished_at=datetime.datetime.utcnow().isoformat())
            return jsonify({'job_id': job_id, 'error': 'ssh_host requis'}), 400

        t = threading.Thread(
            target=_run_ssh_job,
            args=(job_id, host, port, user, password, key_str, script_content),
            daemon=True
        )
        t.start()

    elif method == 'cloudinit':
        # Génère un user-data cloud-init et le sauvegarde en output
        user_data = (
            '#cloud-config\n'
            'runcmd:\n' +
            ''.join(f'  - {line}\n' for line in script_content.splitlines() if line.strip())
        )
        try:
            db.update_postinstall_job(
                job_id, status='success', output=user_data,
                finished_at=datetime.datetime.utcnow().isoformat()
            )
        except Exception as e:
            logger.warning(f'[postinstall] cloudinit update: {e}')

    return jsonify({'job_id': job_id})


# ── Jobs ──────────────────────────────────────────────────────────────────────

@bp.route('/api/clusters/<cluster_id>/vms/<vmtype>/<int:vmid>/postinstall/jobs', methods=['GET'])
def list_jobs(cluster_id: str, vmtype: str, vmid: int):
    return jsonify({'jobs': db.list_postinstall_jobs(cluster_id=cluster_id, vmid=vmid)})


@bp.route('/api/postinstall/jobs', methods=['GET'])
def job_history():
    """Les derniers lancements, sur toutes les VM. La sortie se lit avec /jobs/<id>."""
    try:
        limit = int(request.args.get('limit', 100))
    except ValueError:
        limit = 0
    if not 1 <= limit <= 500:
        return jsonify({'error': 'limit : entre 1 et 500'}), 400
    return jsonify({'jobs': db.recent_postinstall_jobs(request.args.get('cluster_id') or None, limit)})


@bp.route('/api/postinstall/jobs/<job_id>', methods=['GET'])
def get_job(job_id: str):
    try:
        job = db.get_postinstall_job(job_id)
        if not job:
            return jsonify({'error': 'Lancement introuvable'}), 404
        return jsonify(job)
    except Exception as e:
        logger.warning(f'[postinstall] get_job: {e}')
        return jsonify({'error': str(e)}), 500
